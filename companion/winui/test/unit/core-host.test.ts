import { runHost } from "../../src/core/host.ts";
import { frame } from "../../src/core/native-message.ts";
import { createPresence } from "../../src/core/presence.ts";
import {
  createSandbox,
  decodeFrames,
  sleep,
  timeStampFor,
  uniquePipeName,
  waitFor,
  writeJourneysDatabase,
  writeTipsCache
} from "./core-fixtures.ts";
import assert from "node:assert/strict";
import { PassThrough } from "node:stream";
import { describe, test } from "node:test";

const IDENTITY_OPTIONS = {
  version: "9.9.9",
  isStoreBuild: false
};

async function setup({ isRunning = true, isStoreBuild = false }: {
  isRunning?: boolean;
  isStoreBuild?: boolean;
} = {}) {
  const sandbox = createSandbox();
  const pipeName = uniquePipeName();
  const presence = createPresence({ pipeName });
  if (isRunning) {
    await presence.hold(() => {});
  }

  const stdin = new PassThrough();
  const stdout = new PassThrough();
  const chunks: Buffer[] = [];
  const events: string[] = [];
  stdout.on("data", chunk => {
    chunks.push(chunk);
    events.push("answer");
  });
  const options = {
    stdin,
    stdout,
    presence,
    location: sandbox.location,
    settleMilliseconds: 40,
    log: (message: string) => events.push(`log: ${message}`),
    ...IDENTITY_OPTIONS,
    isStoreBuild
  };

  return {
    sandbox,
    presence,
    stdin,
    options,
    events,
    send(request: string) {
      stdin.write(frame(request));
    },
    messages: () => decodeFrames(Buffer.concat(chunks)),
    dispose() {
      presence.release();
      sandbox.dispose();
    }
  };
}

describe("NM host: one request, one answer, exit", () => {
  test("answer order 1: an unknown kind is refused whether or not the app runs", async () => {
    const host = await setup({ isRunning: false });
    host.send("{\"kind\":\"nope\"}");
    const code = await runHost(host.options);

    assert.equal(code, 0);
    assert.deepEqual(host.messages(), [
      "{\"version\":\"9.9.9\",\"ok\":false,\"error\":\"unknown request \\\"nope\\\" - expected one of: journeys, tips, version, watch\"}"
    ]);
    host.dispose();
  });

  test("answer order 2: version is answered without presence", async () => {
    const host = await setup({ isRunning: false });
    host.send("{\"kind\":\"version\"}");
    await runHost(host.options);

    assert.deepEqual(host.messages(), ["{\"version\":\"9.9.9\",\"ok\":true}"]);
    host.dispose();
  });

  test("answer order 3: not running is the not-running answer, before any read", async () => {
    const host = await setup({ isRunning: false });
    host.send("{\"kind\":\"journeys\"}");
    await runHost(host.options);

    assert.deepEqual(host.messages(), [
      "{\"version\":\"9.9.9\",\"ok\":false,\"isRunning\":false,\"error\":\"the companion app is not running\"}"
    ]);
    host.dispose();
  });

  test("answer order 5: reads answer journeys and tips for the named profile", async () => {
    const host = await setup();
    writeJourneysDatabase({
      userData: host.sandbox.userData,
      profile: "Profile 1",
      rows: [{
        timeStamp: timeStampFor(1_700_000_000_000n),
        journeysData: "{\"journeys\":[{\"id\":12345678901234567890}]}"
      }]
    });
    writeTipsCache({
      userData: host.sandbox.userData,
      profile: "Profile 1",
      text: "{\"language\":\"fr\",\"tips\":[1]}"
    });
    host.send("{\"kind\":\"journeys\",\"profile\":\"Profile 1\"}");
    await runHost(host.options);
    host.stdin.end();

    assert.deepEqual(host.messages(), [
      "{\"version\":\"9.9.9\",\"ok\":true,\"profile\":\"Profile 1\",\"journeys\":[{\"id\":12345678901234567890}],\"snapshotTime\":\"2023-11-14T22:13:20.000Z\"}"
    ]);

    const tips = await setup();
    writeJourneysDatabase({
      userData: tips.sandbox.userData,
      profile: "Default",
      rows: []
    });
    writeTipsCache({
      userData: tips.sandbox.userData,
      profile: "Default",
      text: "{\"language\":\"fr\",\"tips\":[1]}"
    });
    tips.send("{\"kind\":\"tips\"}");
    await runHost(tips.options);

    assert.deepEqual(tips.messages(), ["{\"version\":\"9.9.9\",\"ok\":true,\"profile\":\"Default\",\"language\":\"fr\",\"tips\":[1]}"]);
    host.dispose();
    tips.dispose();
  });

  test("a read that finds nothing is the nothing-to-read answer", async () => {
    const host = await setup();
    host.send("{\"kind\":\"journeys\"}");
    await runHost(host.options);

    assert.match(host.messages()[0] ?? "", /"hasEdgeData":false/);
    host.dispose();
  });

  test("a request naming nothing, or anything unreadable, asks for journeys", async () => {
    const requests = [
      "{}",
      "{\"kind\":5}",
      "{\"kind\":null,\"profile\":false}",
      "[1,2]",
      "not json",
      "{\"kind\":\"tips\\u12\"}",
      ""
    ];
    for (const request of requests) {
      const host = await setup();
      host.send(request);
      await runHost(host.options);

      assert.match(host.messages()[0] ?? "", /^\{"version":"9.9.9","ok":false,"hasEdgeData":false,"error":"No Edge profile on this machine has generated any journeys yet"\}$/, request);
      host.dispose();
    }
  });

  test("an empty stdin asks for journeys too", async () => {
    const host = await setup();
    host.stdin.end();
    await runHost(host.options);

    assert.match(host.messages()[0] ?? "", /generated any journeys yet/);
    host.dispose();
  });

  test("a non-string profile is absent: the newest profile is read", async () => {
    const host = await setup();
    writeJourneysDatabase({
      userData: host.sandbox.userData,
      profile: "Default",
      rows: []
    });
    host.send("{\"kind\":\"journeys\",\"profile\":7}");
    await runHost(host.options);

    assert.match(host.messages()[0] ?? "", /"profile":"Default"/);
    host.dispose();
  });

  test("a failing read is a refusal with the error's message", async () => {
    const host = await setup();
    writeTipsCache({
      userData: host.sandbox.userData,
      profile: "Default",
      text: "{"
    });
    host.send("{\"kind\":\"tips\"}");
    await runHost(host.options);

    assert.match(host.messages()[0] ?? "", /"ok":false,"error":"Edge's Copilot tips cache could not be read - /);
    host.dispose();
  });

  test("isLicensed:true is last, and only in a Store build", async () => {
    const store = await setup({ isStoreBuild: true });
    store.send("{\"kind\":\"version\"}");
    await runHost(store.options);

    assert.deepEqual(store.messages(), ["{\"version\":\"9.9.9\",\"ok\":true,\"isLicensed\":true}"]);
    store.dispose();
  });

  test("the log line is written before the answer", async () => {
    const host = await setup();
    host.send("{\"kind\":\"journeys\"}");
    await runHost(host.options);

    assert.deepEqual(host.events, [
      "log: host: journeys - No Edge profile on this machine has generated any journeys yet",
      "answer"
    ]);
    host.dispose();
  });

  test("an ok answer logs ok, and the log carries the kind", async () => {
    const host = await setup({ isRunning: false });
    host.send("{\"kind\":\"version\"}");
    await runHost(host.options);

    assert.equal(host.events[0], "log: host: version - ok");
    host.dispose();
  });

  test("stdout carries exactly one framed answer and a second request is never read", async () => {
    const host = await setup();
    host.stdin.write(Buffer.concat([frame("{\"kind\":\"version\"}"), frame("{\"kind\":\"tips\"}")]));
    const code = await runHost(host.options);

    assert.equal(code, 0);
    assert.equal(host.messages().length, 1);
    host.dispose();
  });
});

describe("a watch request", () => {
  test("is answered watching:true and held until the port closes", async () => {
    const host = await setup();
    writeJourneysDatabase({
      userData: host.sandbox.userData,
      profile: "Default",
      rows: []
    });
    host.send("{\"kind\":\"watch\"}");
    let isDone = false;
    const running = runHost(host.options).then(code => {
      isDone = true;

      return code;
    });
    await waitFor({ isDone: () => host.messages().length === 1 });
    await sleep(100);

    assert.deepEqual(host.messages(), ["{\"version\":\"9.9.9\",\"ok\":true,\"watching\":true}"]);
    assert.equal(isDone, false);
    host.stdin.end();

    assert.equal(await running, 0);
    host.dispose();
  });

  test("with nothing to watch is the nothing-to-read answer, and the host exits", async () => {
    const host = await setup();
    host.send("{\"kind\":\"watch\"}");

    assert.equal(await runHost(host.options), 0);
    assert.deepEqual(host.messages(), [
      "{\"version\":\"9.9.9\",\"ok\":false,\"hasEdgeData\":false,\"error\":\"No Edge profile on this machine has anything to watch yet\"}"
    ]);
    host.dispose();
  });

  test("with the app off is the not-running answer, then sleeps until the app starts and says started", async () => {
    const host = await setup({ isRunning: false });
    host.send("{\"kind\":\"watch\"}");
    const running = runHost(host.options);
    await waitFor({ isDone: () => host.messages().length === 1 });
    await sleep(300);

    assert.equal(host.messages().length, 1);
    await host.presence.hold(() => {});

    assert.equal(await running, 0);
    assert.deepEqual(host.messages().slice(1), ["{\"version\":\"9.9.9\",\"ok\":true,\"started\":true}"]);
    assert.equal(host.events.includes("log: watch: the app started"), true);
    host.dispose();
  });

  test("with the app off, the port closing ends the wait without a word", async () => {
    const host = await setup({ isRunning: false });
    host.send("{\"kind\":\"watch\"}");
    const running = runHost(host.options);
    await waitFor({ isDone: () => host.messages().length === 1 });
    host.stdin.end();

    assert.equal(await running, 0);
    assert.equal(host.messages().length, 1);
    host.dispose();
  });
});
