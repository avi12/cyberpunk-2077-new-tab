import assert from "node:assert/strict";
import { once } from "node:events";
import net from "node:net";
import { describe, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

import { PRESENCE_PIPE_NAME } from "#src/core/presence.ts";

import { cleanUpLater } from "./cleanup.ts";
import { createTestPresence, uniquePipeName, waitFor } from "./core-fixtures.ts";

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
  const presence = createTestPresence({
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

/** Two clients of one pipe: the app, which has not started, and the one that waits for it */
function appAndWaiter() {
  const pipeName = uniquePipeName();

  return {
    app: createTestPresence({ pipeName }),
    waiter: createTestPresence({ pipeName })
  };
}

describe("the presence pipe", () => {
  test("the default pipe name is derived from the host name", () => {
    assert.equal(PRESENCE_PIPE_NAME, "\\\\.\\pipe\\com.avi12.cyber_journeys.presence");
  });

  test("nothing holds it: not running, no version, no process, no stop", async () => {
    const presence = createTestPresence();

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
  });

  test("a second hold on an owned pipe is false, and does not disturb the first", async () => {
    const { pipeName, presence } = await started();
    const second = createTestPresence({ pipeName });

    assert.equal(await second.hold(() => {}), false);
    assert.equal(await presence.isRunning(), true);
  });

  test("a stop is acknowledged first and then handed to the app", async () => {
    const { presence, stopRequests } = await started();

    assert.equal(await presence.requestStop(), true);
    assert.equal(await waitFor(() => stopRequests() === 1), true);
  });

  test("any other word, a probe that says nothing, and a longer-than-64-byte word get no answer and no stop", async () => {
    const { pipeName, presence, stopRequests } = await started();

    for (const text of ["hello", `stop${"x".repeat(100)}`, `${"x".repeat(64)}stop`]) {
      assert.equal(
        await sendRaw({
          pipeName,
          text
        }),
        "",
        text
      );
    }

    assert.equal(await presence.isRunning(), true);
    await sleep(50);

    assert.equal(stopRequests(), 0);
  });

  test("only the first 64 bytes of a request are read", async () => {
    const { pipeName } = await started({ version: "7" });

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
  });

  test("releasing takes the pipe away, and is safe twice", async () => {
    const { presence } = await started();
    presence.release();
    presence.release();

    assert.equal(await presence.waitUntilRunning(false), true);
    assert.equal(await presence.isRunning(), false);
  });

  test("waitUntilRunning(true) sees an app that starts a moment later", async () => {
    const { app, waiter } = appAndWaiter();
    const waiting = waiter.waitUntilRunning(true);
    await sleep(250);
    await app.hold(() => {});

    assert.equal(await waiting, true);
  });

  test("a ~250 ms poll: waitUntilStarted resolves true once the app holds, at once if it already does", async () => {
    const { app, waiter } = appAndWaiter();
    const abort = new AbortController();
    const waiting = waiter.waitUntilStarted(abort.signal);
    await sleep(300);
    await app.hold(() => {});

    assert.equal(await waiting, true);
    assert.equal(await waiter.waitUntilStarted(abort.signal), true);
  });

  test("waitUntilStarted is false when the port closes first", async () => {
    const waiter = createTestPresence();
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

    assert.equal(await waitFor(() => stops === 1), true);
    watching?.close();
  });

  test("runningProcess is undefined when the answer is not a live process id", async () => {
    const pipeName = uniquePipeName();
    const impostor = net.createServer(socket => {
      socket.on("error", () => {});
      socket.once("data", () => socket.end("99999999"));
    });
    cleanUpLater(() => impostor.close());
    await once(impostor.listen(pipeName), "listening");

    assert.equal(await createTestPresence({ pipeName }).runningProcess(), undefined);
  });
});
