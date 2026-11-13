import assert from "node:assert/strict";
import net from "node:net";
import { describe, test } from "node:test";

import { createPresence, PRESENCE_PIPE_NAME } from "../../src/core/presence.ts";
import { sleep, uniquePipeName, waitFor } from "./core-fixtures.ts";

function sendRaw({ pipeName, text }: { pipeName: string; text: string }) {
  return new Promise<string>(resolve => {
    const socket = net.connect(pipeName, () => socket.write(text));
    let reply = "";
    socket.on("data", chunk => {
      reply += chunk.toString("utf8");
    });
    socket.on("close", () => resolve(reply));
    socket.on("error", () => resolve(reply));
  });
}

async function started(options: { version?: string } = {}) {
  const pipeName = uniquePipeName();
  const presence = createPresence({
    pipeName,
    ...options
  });
  let stopRequests = 0;

  assert.equal(await presence.hold(() => stopRequests++), true);

  return {
    pipeName,
    presence,
    stopRequests: () => stopRequests
  };
}

describe("the presence pipe", () => {
  test("the default pipe name is derived from the host name", () => {
    assert.equal(PRESENCE_PIPE_NAME, "\\\\.\\pipe\\com.avi12.cyber_journeys.presence");
  });

  test("nothing holds it: not running, no version, no process, no stop", async () => {
    const presence = createPresence({ pipeName: uniquePipeName() });

    assert.equal(await presence.isRunning(), false);
    assert.equal(await presence.ask("version"), "");
    assert.equal(await presence.runningProcess(), undefined);
    assert.equal(await presence.requestStop(), false);
    assert.equal(await presence.watchApp(() => {}), undefined);
  });

  test("a held pipe is running and answers version and pid", async () => {
    const { presence } = await started({ version: "4.5.6" });

    assert.equal(await presence.isRunning(), true);
    assert.equal(await presence.ask("version"), "4.5.6");
    assert.equal(await presence.ask("pid"), String(process.pid));
    assert.equal(await presence.runningProcess(), process.pid);
    presence.release();
  });

  test("a second hold on an owned pipe is false, and does not disturb the first", async () => {
    const { pipeName, presence } = await started();
    const second = createPresence({ pipeName });

    assert.equal(await second.hold(() => {}), false);
    assert.equal(await presence.isRunning(), true);
    presence.release();
  });

  test("a stop is acknowledged first and then handed to the app", async () => {
    const { presence, stopRequests } = await started();

    assert.equal(await presence.requestStop(), true);
    assert.equal(await waitFor({ isDone: () => stopRequests() === 1 }), true);
    presence.release();
  });

  test("any other word, a probe that says nothing, and a longer-than-64-byte word get no answer and no stop", async () => {
    const { pipeName, presence, stopRequests } = await started();

    assert.equal(
      await sendRaw({
        pipeName,
        text: "hello"
      }),
      ""
    );
    assert.equal(
      await sendRaw({
        pipeName,
        text: `stop${"x".repeat(100)}`
      }),
      ""
    );
    assert.equal(
      await sendRaw({
        pipeName,
        text: `${"x".repeat(64)}stop`
      }),
      ""
    );
    assert.equal(await presence.isRunning(), true);
    await sleep(50);

    assert.equal(stopRequests(), 0);
    presence.release();
  });

  test("only the first 64 bytes of a request are read", async () => {
    const { pipeName, presence } = await started({ version: "7" });

    assert.equal(
      await sendRaw({
        pipeName,
        text: `version${"\0".repeat(60)}`
      }),
      ""
    );
    assert.equal(
      await sendRaw({
        pipeName,
        text: "version"
      }),
      "7"
    );
    presence.release();
  });

  test("releasing takes the pipe away, and is safe twice", async () => {
    const { presence } = await started();
    presence.release();
    presence.release();

    assert.equal(await presence.waitUntilRunning(false), true);
    assert.equal(await presence.isRunning(), false);
  });

  test("waitUntilRunning(true) sees an app that starts a moment later", async () => {
    const pipeName = uniquePipeName();
    const waiter = createPresence({ pipeName });
    const app = createPresence({ pipeName });
    const waiting = waiter.waitUntilRunning(true);
    await sleep(250);
    await app.hold(() => {});

    assert.equal(await waiting, true);
    app.release();
  });

  test("a ~250 ms poll: waitUntilStarted resolves true once the app holds, at once if it already does", async () => {
    const pipeName = uniquePipeName();
    const waiter = createPresence({ pipeName });
    const app = createPresence({ pipeName });
    const abort = new AbortController();
    const waiting = waiter.waitUntilStarted(abort.signal);
    await sleep(300);
    await app.hold(() => {});

    assert.equal(await waiting, true);
    assert.equal(await waiter.waitUntilStarted(abort.signal), true);
    app.release();
  });

  test("waitUntilStarted is false when the port closes first", async () => {
    const waiter = createPresence({ pipeName: uniquePipeName() });
    const abort = new AbortController();
    const waiting = waiter.waitUntilStarted(abort.signal);
    await sleep(100);
    abort.abort();

    assert.equal(await waiting, false);
  });

  test("watchApp hears the app go, and not a close by the caller", async () => {
    const { presence } = await started();
    let stops = 0;
    const watching = await presence.watchApp(() => stops++);
    const ignored = await presence.watchApp(() => (stops += 100));
    ignored?.close();
    await sleep(50);

    assert.equal(stops, 0);
    presence.release();

    assert.equal(await waitFor({ isDone: () => stops === 1 }), true);
    watching?.close();
  });

  test("runningProcess is undefined when the answer is not a live process id", async () => {
    const pipeName = uniquePipeName();
    const impostor = await presenceThatSays({
      pipeName,
      answer: "99999999"
    });

    assert.equal(await createPresence({ pipeName }).runningProcess(), undefined);
    impostor.close();
  });
});

async function presenceThatSays({ pipeName, answer }: { pipeName: string; answer: string }) {
  const server = net.createServer(socket => {
    socket.on("error", () => {});
    socket.once("data", () => socket.end(answer));
  });
  await new Promise<void>(resolve => {
    server.listen(pipeName, resolve);
  });

  return server;
}
