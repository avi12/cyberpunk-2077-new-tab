import assert from "node:assert/strict";
import { rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { PassThrough } from "node:stream";
import { describe, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

import { runWatch, watchReady, watchSources } from "#src/core/watch.ts";

import { cleanUpLater } from "./cleanup.ts";
import { createSandbox, createTestPresence, decodeFrames, timeStampFor, waitFor } from "./core-fixtures.ts";

const CHANGED_JOURNEYS = '{"version":"1","ok":true,"changed":"journeys"}';

const CHANGED_TIPS = '{"version":"1","ok":true,"changed":"tips"}';

type Sandbox = ReturnType<typeof createSandbox>;

function writeBothFamilies(sandbox: Sandbox) {
  sandbox.writeJourneys({ rows: [[timeStampFor(1_700_000_000_000n), "{}"]] });
  sandbox.writeTips();
}

/** A watch that is up, over whatever `prepare` put in its sandbox */
async function start({
  prepare = writeBothFamilies,
  timing = { settleMilliseconds: 60 }
}: {
  prepare?: (sandbox: Sandbox) => void;
  timing?: { settleMilliseconds?: number };
} = {}) {
  const sandbox = createSandbox();
  prepare(sandbox);
  const presence = createTestPresence();
  await presence.hold(() => {});
  const stdin = new PassThrough();
  const stdout = new PassThrough();
  const chunks: Buffer[] = [];
  const log: string[] = [];
  stdout.on("data", chunk => chunks.push(chunk));
  const running = runWatch({
    profile: "",
    stdin,
    stdout,
    presence,
    startWith: "hold",
    location: sandbox.location,
    ...timing,
    version: "1",
    isStoreBuild: false,
    log: message => log.push(message)
  });
  cleanUpLater(() => {
    stdin.end();

    return running;
  });
  await sleep(100);

  function messages() {
    return decodeFrames(Buffer.concat(chunks));
  }

  return {
    sandbox,
    presence,
    stdin,
    running,
    log,
    messages,
    hasMessages: (count: number) => waitFor(() => messages().length === count)
  };
}

function rewriteTips({
  sandbox,
  seconds,
  profile = "Default"
}: {
  sandbox: Sandbox;
  seconds: number;
  profile?: string;
}) {
  sandbox.writeTips({
    profile,
    text: `{"at":${seconds}}`,
    modifiedSeconds: seconds
  });
}

function sourcesOf({ location }: Sandbox) {
  return watchSources({
    profile: "",
    location
  });
}

function readyAnswer({ location }: Sandbox) {
  return watchReady({
    profile: "",
    location
  }).toJson({
    version: "1",
    isStoreBuild: false
  });
}

describe("which families are watched", () => {
  test("both families when both files exist, in the profile directories of the files", () => {
    const sandbox = createSandbox();
    writeBothFamilies(sandbox);

    assert.deepEqual(
      sourcesOf(sandbox).map(source => [source.kind, source.directory]),
      [
        ["journeys", path.join(sandbox.userData, "Default", "EdgeJourneys")],
        ["tips", path.join(sandbox.userData, "Default", "Copilot Tips")]
      ]
    );
  });

  test("the journeys filter is EdgeJourneys.db* and the tips filter is the cache file", () => {
    const sandbox = createSandbox();
    writeBothFamilies(sandbox);
    const [journeys, tips] = sourcesOf(sandbox);

    for (const name of ["EdgeJourneys.db", "EdgeJourneys.db-wal", "EdgeJourneys.db-shm", "edgejourneys.db-journal"]) {
      assert.equal(journeys?.isMatch(name), true, name);
    }

    assert.equal(journeys?.isMatch("Other.db"), false);
    assert.equal(tips?.isMatch("CopilotTipsCache.json"), true);
    assert.equal(tips?.isMatch("CopilotTipsCache.json.tmp"), false);
  });

  test("the two families can settle on different profiles, as two reads can", () => {
    const sandbox = createSandbox();
    sandbox.writeJourneys();
    sandbox.writeTips({ profile: "Profile 1" });

    assert.deepEqual(
      sourcesOf(sandbox).map(source => path.basename(path.dirname(source.directory))),
      ["Default", "Profile 1"]
    );
  });

  test("watchReady is watching:true with something to watch, the exact refusal without", () => {
    const sandbox = createSandbox();

    assert.equal(
      readyAnswer(sandbox),
      '{"version":"1","ok":false,"hasEdgeData":false,"error":"No Edge profile on this machine has anything to watch yet"}'
    );
    sandbox.writeTips();

    assert.equal(readyAnswer(sandbox), '{"version":"1","ok":true,"watching":true}');
  });
});

describe("the watch session", () => {
  test("says only that a family changed, never what", async () => {
    const watch = await start();
    rewriteTips({
      ...watch,
      seconds: 1_700_000_500
    });

    assert.equal(await watch.hasMessages(1), true);
    assert.deepEqual(watch.messages(), [CHANGED_TIPS]);
    assert.ok(watch.log.includes("watch: holding - journeys, tips"));
    assert.ok(watch.log.some(line => line.startsWith("watch: tips changed - ")));
  });

  test("a new journeys snapshot is a journeys change", async () => {
    const watch = await start();
    watch.sandbox.writeJourneys({ rows: [[timeStampFor(1_700_000_900_000n), "{}"]] });

    assert.equal(await watch.hasMessages(1), true);
    assert.deepEqual(watch.messages(), [CHANGED_JOURNEYS]);
  });

  test("a write that did not move the fingerprint (an unrelated table) says nothing", async () => {
    const watch = await start();
    watch.sandbox.writeJourneys({ hasOtherTable: true });
    await sleep(500);

    assert.deepEqual(watch.messages(), []);
  });

  test("a fingerprint of 0 (the file went away) is ignored, not reported", async () => {
    const watch = await start();
    const file = watch.sandbox.writeTips({ modifiedSeconds: 1_700_000_600 });
    await watch.hasMessages(1);
    const before = watch.messages().length;
    rmSync(file);
    await sleep(500);

    assert.equal(watch.messages().length, before);
  });

  test("a burst of writes is one check after 700 ms-style settling, so one push", async () => {
    const watch = await start();
    for (let i = 1; i <= 5; i++) {
      rewriteTips({
        ...watch,
        seconds: 1_700_001_000 + i
      });
      await sleep(10);
    }

    assert.equal(await waitFor(() => watch.messages().length >= 1), true);
    await sleep(400);

    assert.deepEqual(watch.messages(), [CHANGED_TIPS]);
  });

  test("the debounce default is 700 ms", async () => {
    const watch = await start({
      timing: {}
    });
    const wrote = Date.now();
    rewriteTips({
      ...watch,
      seconds: 1_700_002_000
    });
    await watch.hasMessages(1);

    assert.ok(Date.now() - wrote >= 650, `pushed after ${Date.now() - wrote} ms`);
  });

  test("the profile file changing re-arms the watchers on the new profile's directory", async () => {
    const watch = await start({
      prepare(sandbox) {
        sandbox.writeTips({ modifiedSeconds: 1_700_003_000 });
        sandbox.writeTips({
          profile: "Profile 1",
          text: '{"a":1}',
          modifiedSeconds: 1_700_003_100
        });
        writeFileSync(path.join(sandbox.appData, "profile"), "Default");
      }
    });
    writeFileSync(path.join(watch.sandbox.appData, "profile"), "Profile 1");

    assert.equal(await waitFor(() => watch.messages().length > 0), true);
    assert.deepEqual(watch.messages(), [CHANGED_TIPS]);
    assert.ok(watch.log.some(line => line.startsWith("watch: following the profile")));
    rewriteTips({
      ...watch,
      profile: "Profile 1",
      seconds: 1_700_003_900
    });

    assert.equal(await watch.hasMessages(2), true);
  });

  test("the app being quit ends the watch with the not-running answer and the process waits for the app", async () => {
    const watch = await start();
    watch.presence.release();

    assert.equal(await watch.hasMessages(1), true);
    assert.deepEqual(watch.messages(), [
      '{"version":"1","ok":false,"isRunning":false,"error":"the companion app is not running"}'
    ]);
    assert.ok(watch.log.includes("watch: over - the app stopped"));
    rewriteTips({
      ...watch,
      seconds: 1_700_004_000
    });
    await sleep(300);

    assert.equal(watch.messages().length, 1);
    await watch.presence.hold(() => {});

    assert.equal(await watch.running, 0);
    assert.deepEqual(watch.messages().slice(1), ['{"version":"1","ok":true,"started":true}']);
  });

  test("a stdin that ends while the app waits ends the process with no word", async () => {
    const watch = await start();
    watch.presence.release();
    await watch.hasMessages(1);
    watch.stdin.end();

    assert.equal(await watch.running, 0);
    assert.equal(watch.messages().length, 1);
  });

  test("the port closing ends the watch at once and silently", async () => {
    const watch = await start();
    watch.stdin.write(Buffer.from([2, 0, 0, 0, 0x7b, 0x7d]));
    await sleep(50);
    watch.stdin.end();

    assert.equal(await watch.running, 0);
    assert.deepEqual(watch.messages(), []);
  });
});
