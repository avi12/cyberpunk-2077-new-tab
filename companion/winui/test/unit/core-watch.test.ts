import assert from "node:assert/strict";
import { rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { PassThrough } from "node:stream";
import { describe, test } from "node:test";

import { createPresence } from "../../src/core/presence.ts";
import { runWatch, watchReady, watchSources } from "../../src/core/watch.ts";
import {
  createSandbox,
  decodeFrames,
  setModifiedTime,
  sleep,
  timeStampFor,
  uniquePipeName,
  waitFor,
  writeJourneysDatabase,
  writeTipsCache
} from "./core-fixtures.ts";

const SETTLE = 60;

const CHANGED_JOURNEYS = '{"version":"1","ok":true,"changed":"journeys"}';

const CHANGED_TIPS = '{"version":"1","ok":true,"changed":"tips"}';

async function start({
  hasTips = true,
  hasJourneys = true,
  startWith = "hold"
}: {
  hasTips?: boolean;
  hasJourneys?: boolean;
  startWith?: "hold" | "await";
} = {}) {
  const sandbox = createSandbox();
  if (hasJourneys) {
    writeJourneysDatabase({
      userData: sandbox.userData,
      profile: "Default",
      rows: [
        {
          timeStamp: timeStampFor(1_700_000_000_000n),
          journeysData: "{}"
        }
      ]
    });
  }

  if (hasTips) {
    writeTipsCache({
      userData: sandbox.userData,
      profile: "Default",
      text: "{}"
    });
  }

  const presence = createPresence({ pipeName: uniquePipeName() });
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
    startWith,
    location: sandbox.location,
    settleMilliseconds: SETTLE,
    version: "1",
    isStoreBuild: false,
    log: message => log.push(message)
  });
  await sleep(100);

  return {
    sandbox,
    presence,
    stdin,
    running,
    log,
    messages: () => decodeFrames(Buffer.concat(chunks)),
    async stop() {
      stdin.end();
      await running;
      presence.release();
      sandbox.dispose();
    }
  };
}

function rewrite({ file, seconds }: { file: string; seconds: number }) {
  writeFileSync(file, `{"at":${seconds}}`);
  setModifiedTime({
    file,
    seconds
  });
}

function tipsFile(userData: string) {
  return path.join(userData, "Default", "Copilot Tips", "CopilotTipsCache.json");
}

describe("which families are watched", () => {
  test("both families when both files exist, in the profile directories of the files", () => {
    const sandbox = createSandbox();
    writeJourneysDatabase({
      userData: sandbox.userData,
      profile: "Default",
      rows: []
    });
    writeTipsCache({
      userData: sandbox.userData,
      profile: "Default",
      text: "{}"
    });
    const sources = watchSources({
      profile: "",
      location: sandbox.location
    });

    assert.deepEqual(
      sources.map(source => [source.kind, source.directory]),
      [
        ["journeys", path.join(sandbox.userData, "Default", "EdgeJourneys")],
        ["tips", path.join(sandbox.userData, "Default", "Copilot Tips")]
      ]
    );
    sandbox.dispose();
  });

  test("the journeys filter is EdgeJourneys.db* and the tips filter is the cache file", () => {
    const sandbox = createSandbox();
    writeJourneysDatabase({
      userData: sandbox.userData,
      profile: "Default",
      rows: []
    });
    writeTipsCache({
      userData: sandbox.userData,
      profile: "Default",
      text: "{}"
    });
    const [journeys, tips] = watchSources({
      profile: "",
      location: sandbox.location
    });

    for (const name of ["EdgeJourneys.db", "EdgeJourneys.db-wal", "EdgeJourneys.db-shm", "edgejourneys.db-journal"]) {
      assert.equal(journeys?.isMatch(name), true, name);
    }

    assert.equal(journeys?.isMatch("Other.db"), false);
    assert.equal(tips?.isMatch("CopilotTipsCache.json"), true);
    assert.equal(tips?.isMatch("CopilotTipsCache.json.tmp"), false);
    sandbox.dispose();
  });

  test("the two families can settle on different profiles, as two reads can", () => {
    const sandbox = createSandbox();
    writeJourneysDatabase({
      userData: sandbox.userData,
      profile: "Default",
      rows: []
    });
    writeTipsCache({
      userData: sandbox.userData,
      profile: "Profile 1",
      text: "{}"
    });
    const sources = watchSources({
      profile: "",
      location: sandbox.location
    });

    assert.deepEqual(
      sources.map(source => path.basename(path.dirname(source.directory))),
      ["Default", "Profile 1"]
    );
    sandbox.dispose();
  });

  test("watchReady is watching:true with something to watch, the exact refusal without", () => {
    const sandbox = createSandbox();

    assert.equal(
      watchReady({
        profile: "",
        location: sandbox.location
      }).toJson({
        version: "1",
        isStoreBuild: false
      }),
      '{"version":"1","ok":false,"hasEdgeData":false,"error":"No Edge profile on this machine has anything to watch yet"}'
    );
    writeTipsCache({
      userData: sandbox.userData,
      profile: "Default",
      text: "{}"
    });

    assert.equal(
      watchReady({
        profile: "",
        location: sandbox.location
      }).toJson({
        version: "1",
        isStoreBuild: false
      }),
      '{"version":"1","ok":true,"watching":true}'
    );
    sandbox.dispose();
  });
});

describe("the watch session", () => {
  test("says only that a family changed, never what", async () => {
    const watch = await start();
    rewrite({
      file: tipsFile(watch.sandbox.userData),
      seconds: 1_700_000_500
    });

    assert.equal(await waitFor({ isDone: () => watch.messages().length === 1 }), true);
    assert.deepEqual(watch.messages(), [CHANGED_TIPS]);
    assert.ok(watch.log.includes("watch: holding - journeys, tips"));
    assert.ok(watch.log.some(line => line.startsWith("watch: tips changed - ")));
    await watch.stop();
  });

  test("a new journeys snapshot is a journeys change", async () => {
    const watch = await start();
    writeJourneysDatabase({
      userData: watch.sandbox.userData,
      profile: "Default",
      rows: [
        {
          timeStamp: timeStampFor(1_700_000_900_000n),
          journeysData: "{}"
        }
      ]
    });

    assert.equal(await waitFor({ isDone: () => watch.messages().length === 1 }), true);
    assert.deepEqual(watch.messages(), [CHANGED_JOURNEYS]);
    await watch.stop();
  });

  test("a write that did not move the fingerprint (an unrelated table) says nothing", async () => {
    const watch = await start();
    writeJourneysDatabase({
      userData: watch.sandbox.userData,
      profile: "Default",
      rows: [],
      hasOtherTable: true
    });
    await sleep(500);

    assert.deepEqual(watch.messages(), []);
    await watch.stop();
  });

  test("a fingerprint of 0 (the file went away) is ignored, not reported", async () => {
    const watch = await start();
    const file = tipsFile(watch.sandbox.userData);
    writeFileSync(file, "{}");
    setModifiedTime({
      file,
      seconds: 1_700_000_600
    });
    await waitFor({ isDone: () => watch.messages().length === 1 });
    const before = watch.messages().length;
    rmSync(file);
    await sleep(500);

    assert.equal(watch.messages().length, before);
    await watch.stop();
  });

  test("a burst of writes is one check after 700 ms-style settling, so one push", async () => {
    const watch = await start();
    for (let i = 1; i <= 5; i++) {
      rewrite({
        file: tipsFile(watch.sandbox.userData),
        seconds: 1_700_001_000 + i
      });
      await sleep(10);
    }

    assert.equal(await waitFor({ isDone: () => watch.messages().length >= 1 }), true);
    await sleep(400);

    assert.deepEqual(watch.messages(), [CHANGED_TIPS]);
    await watch.stop();
  });

  test("the debounce default is 700 ms", async () => {
    const sandbox = createSandbox();
    writeTipsCache({
      userData: sandbox.userData,
      profile: "Default",
      text: "{}"
    });
    const presence = createPresence({ pipeName: uniquePipeName() });
    await presence.hold(() => {});
    const stdin = new PassThrough();
    const stdout = new PassThrough();
    const chunks: Buffer[] = [];
    stdout.on("data", chunk => chunks.push(chunk));
    const running = runWatch({
      profile: "",
      stdin,
      stdout,
      presence,
      startWith: "hold",
      location: sandbox.location,
      version: "1",
      isStoreBuild: false,
      log() {}
    });
    await sleep(100);
    const wrote = Date.now();
    rewrite({
      file: tipsFile(sandbox.userData),
      seconds: 1_700_002_000
    });
    await waitFor({ isDone: () => chunks.length > 0 });

    assert.ok(Date.now() - wrote >= 650, `pushed after ${Date.now() - wrote} ms`);
    stdin.end();
    await running;
    presence.release();
    sandbox.dispose();
  });

  test("the profile file changing re-arms the watchers on the new profile's directory", async () => {
    const sandbox = createSandbox();
    writeTipsCache({
      userData: sandbox.userData,
      profile: "Default",
      text: "{}"
    });
    writeTipsCache({
      userData: sandbox.userData,
      profile: "Profile 1",
      text: '{"a":1}'
    });
    setModifiedTime({
      file: tipsFile(sandbox.userData),
      seconds: 1_700_003_000
    });
    setModifiedTime({
      file: path.join(sandbox.userData, "Profile 1", "Copilot Tips", "CopilotTipsCache.json"),
      seconds: 1_700_003_100
    });
    const presence = createPresence({ pipeName: uniquePipeName() });
    await presence.hold(() => {});
    const stdin = new PassThrough();
    const stdout = new PassThrough();
    const chunks: Buffer[] = [];
    const log: string[] = [];
    stdout.on("data", chunk => chunks.push(chunk));
    writeFileSync(path.join(sandbox.appData, "profile"), "Default");
    const running = runWatch({
      profile: "",
      stdin,
      stdout,
      presence,
      startWith: "hold",
      location: sandbox.location,
      settleMilliseconds: SETTLE,
      version: "1",
      isStoreBuild: false,
      log: message => log.push(message)
    });
    await sleep(100);
    writeFileSync(path.join(sandbox.appData, "profile"), "Profile 1");

    assert.equal(await waitFor({ isDone: () => chunks.length > 0 }), true);
    assert.deepEqual(decodeFrames(Buffer.concat(chunks)), [CHANGED_TIPS]);
    assert.ok(log.some(line => line.startsWith("watch: following the profile")));
    const second = path.join(sandbox.userData, "Profile 1", "Copilot Tips", "CopilotTipsCache.json");
    rewrite({
      file: second,
      seconds: 1_700_003_900
    });

    assert.equal(await waitFor({ isDone: () => decodeFrames(Buffer.concat(chunks)).length === 2 }), true);
    stdin.end();
    await running;
    presence.release();
    sandbox.dispose();
  });

  test("the app being quit ends the watch with the not-running answer and the process waits for the app", async () => {
    const watch = await start();
    watch.presence.release();

    assert.equal(await waitFor({ isDone: () => watch.messages().length === 1 }), true);
    assert.deepEqual(watch.messages(), [
      '{"version":"1","ok":false,"isRunning":false,"error":"the companion app is not running"}'
    ]);
    assert.ok(watch.log.includes("watch: over - the app stopped"));
    rewrite({
      file: tipsFile(watch.sandbox.userData),
      seconds: 1_700_004_000
    });
    await sleep(300);

    assert.equal(watch.messages().length, 1);
    await watch.presence.hold(() => {});

    assert.equal(await watch.running, 0);
    assert.deepEqual(watch.messages().slice(1), ['{"version":"1","ok":true,"started":true}']);
    watch.presence.release();
    watch.sandbox.dispose();
  });

  test("a stdin that ends while the app waits ends the process with no word", async () => {
    const watch = await start();
    watch.presence.release();
    await waitFor({ isDone: () => watch.messages().length === 1 });
    watch.stdin.end();

    assert.equal(await watch.running, 0);
    assert.equal(watch.messages().length, 1);
    watch.sandbox.dispose();
  });

  test("the port closing ends the watch at once and silently", async () => {
    const watch = await start();
    watch.stdin.write(Buffer.from([2, 0, 0, 0, 0x7b, 0x7d]));
    await sleep(50);
    watch.stdin.end();

    assert.equal(await watch.running, 0);
    assert.deepEqual(watch.messages(), []);
    watch.presence.release();
    watch.sandbox.dispose();
  });
});
