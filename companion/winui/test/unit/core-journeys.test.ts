import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, test } from "node:test";

import type { ProfileLocation } from "#src/core/edge-paths.ts";
import { newestSnapshotTime, readJourneys } from "#src/core/journeys.ts";
import { readTips, tipsCachedAt } from "#src/core/tips.ts";

import { createSandbox, timeStampFor } from "./core-fixtures.ts";

const OPTIONS = {
  version: "1",
  isStoreBuild: false
};

const SAMPLE_MILLISECONDS = 1_700_000_000_123n;

const SAMPLE_ISO_TIME = "2023-11-14T22:13:20.123Z";

/** A sandbox, or its location with something else in it */
interface Reading {
  location: ProfileLocation;
  profile?: string;
}

function journeysJson({ location, profile = "" }: Reading) {
  return readJourneys({
    profile,
    location
  }).toJson(OPTIONS);
}

function journeysAnswer(reading: Reading) {
  return JSON.parse(journeysJson(reading));
}

function newestTime({ location }: Reading) {
  return newestSnapshotTime({
    profile: "",
    location
  });
}

function tipsJson({ location }: Reading) {
  return readTips({
    profile: "",
    location
  }).toJson(OPTIONS);
}

function tipsTime({ location }: Reading) {
  return tipsCachedAt({
    profile: "",
    location
  });
}

function withJourneys(journeysData = '{"journeys":[{"id":1}]}') {
  const sandbox = createSandbox();
  sandbox.writeJourneys({ rows: [[timeStampFor(SAMPLE_MILLISECONDS), journeysData]] });

  return sandbox;
}

function lockJourneys({ userData }: { userData: string }) {
  const locker = new DatabaseSync(path.join(userData, "Default", "EdgeJourneys", "EdgeJourneys.db"));
  locker.exec("BEGIN EXCLUSIVE");

  return locker;
}

describe("DB profile resolution", () => {
  test("a named profile with a database is the one read", () => {
    const sandbox = withJourneys();
    sandbox.writeJourneys({
      profile: "Profile 1",
      rows: [[5n, '{"journeys":[2]}']]
    });

    assert.equal(
      journeysAnswer({
        ...sandbox,
        profile: "Profile 1"
      }).profile,
      "Profile 1"
    );
  });

  test("a name with no database falls back to the newest profile by modified time", () => {
    const sandbox = createSandbox();
    sandbox.writeJourneys({ modifiedSeconds: 1_700_000_000 });
    sandbox.writeJourneys({
      profile: "Profile 2",
      modifiedSeconds: 1_700_000_100
    });

    for (const profile of ["Missing", ""]) {
      assert.equal(
        journeysAnswer({
          ...sandbox,
          profile
        }).profile,
        "Profile 2"
      );
    }
  });

  test("a modified-time tie keeps the first profile listed (strictly greater wins)", () => {
    const sandbox = createSandbox();
    for (const profile of ["Default", "Profile 1"]) {
      sandbox.writeJourneys({
        profile,
        modifiedSeconds: 1_700_000_000
      });
    }

    assert.equal(journeysAnswer(sandbox).profile, "Default");
  });

  test("only Default and Profile <digits> are profiles", () => {
    const sandbox = createSandbox();
    for (const profile of ["Guest Profile", "System Profile", "Profile ", "Profile x", "profile 1", "Profile 1 copy"]) {
      sandbox.writeJourneys({ profile });
    }

    assert.equal(journeysAnswer(sandbox).hasEdgeData, false);
    sandbox.writeJourneys({ profile: "Profile 12" });

    assert.equal(journeysAnswer(sandbox).profile, "Profile 12");
  });

  test("the stored choice is used when no profile is named, and ignored when its file is gone", () => {
    const sandbox = withJourneys();
    sandbox.writeJourneys({ profile: "Profile 1" });
    function answerWithChoice(choice: string) {
      return journeysAnswer({
        location: {
          ...sandbox.location,
          choice: () => choice
        }
      });
    }

    assert.equal(answerWithChoice("Profile 1").profile, "Profile 1");
    assert.equal(answerWithChoice("Profile 9").ok, true);
  });

  test("the choice file in the app data directory is read when no choice is injected", () => {
    const sandbox = withJourneys();
    sandbox.writeJourneys({ profile: "Profile 1" });
    writeFileSync(path.join(sandbox.appData, "profile"), "Profile 1\r\n");

    assert.equal(journeysAnswer(sandbox).profile, "Profile 1");
  });
});

describe("DB the read", () => {
  test("the newest row by time_stamp is read, with its time as ISO milliseconds", () => {
    const sandbox = createSandbox();
    sandbox.writeJourneys({
      rows: [
        [timeStampFor(1_600_000_000_000n), '{"journeys":["old"]}'],
        [timeStampFor(SAMPLE_MILLISECONDS), '{"journeys":["new"]}']
      ]
    });
    const answer = journeysAnswer(sandbox);

    assert.deepEqual(answer.journeys, ["new"]);
    assert.equal(answer.snapshotTime, SAMPLE_ISO_TIME);
  });

  test("a time_stamp above 2^53 keeps its millisecond, and microseconds truncate toward it", () => {
    const sandbox = createSandbox();
    const stamp = timeStampFor(SAMPLE_MILLISECONDS) + 999n;
    sandbox.writeJourneys({ rows: [[stamp, '{"journeys":[]}']] });

    assert.ok(stamp > BigInt(Number.MAX_SAFE_INTEGER));
    assert.equal(journeysAnswer(sandbox).snapshotTime, SAMPLE_ISO_TIME);
  });

  test("JS the journeys array is the original text, numbers and spacing untouched", () => {
    const sandbox = withJourneys('{"x":1,"journeys" : [ {"id":12345678901234567890,"n":1.50,"e":1E3} ] }');

    assert.ok(journeysJson(sandbox).includes('"journeys":[ {"id":12345678901234567890,"n":1.50,"e":1E3} ]'));
  });

  test("no rows is ok with journeys [] and a null snapshot time", () => {
    const sandbox = createSandbox();
    sandbox.writeJourneys();

    assert.equal(
      journeysJson(sandbox),
      '{"version":"1","ok":true,"profile":"Default","journeys":[],"snapshotTime":null}'
    );
  });

  test("a stored value whose journeys is not an array becomes []", () => {
    assert.deepEqual(journeysAnswer(withJourneys('{"journeys":{"a":1}}')).journeys, []);
  });

  test("no profile has a database: the exact nothing-to-read answer", () => {
    assert.equal(
      journeysJson(createSandbox()),
      '{"version":"1","ok":false,"hasEdgeData":false,"error":"No Edge profile on this machine has generated any journeys yet"}'
    );
  });

  test("a missing User Data folder is nothing to read, not a crash", () => {
    const { location, root } = createSandbox();

    assert.equal(
      journeysAnswer({
        location: {
          ...location,
          userData: path.join(root, "absent")
        }
      }).hasEdgeData,
      false
    );
  });
});

describe("and DB-13 live read, copy fallback and errors", () => {
  function assertNoCopy(sandbox: ReturnType<typeof createSandbox>) {
    assert.equal(existsSync(path.join(sandbox.appData, "snapshot")), false);
    assert.equal(sandbox.log().includes("reading a copy"), false);
  }

  test("the live file is read read-only, without a copy", () => {
    const sandbox = withJourneys();
    journeysJson(sandbox);

    assertNoCopy(sandbox);
  });

  test("a live database that will not read falls back to a copy, logs why, and removes the copy", () => {
    const sandbox = withJourneys();
    const locker = lockJourneys(sandbox);
    const answer = journeysAnswer(sandbox);
    locker.close();

    assert.deepEqual(answer.journeys, [{ id: 1 }]);
    assert.match(sandbox.log(), /journeys: the live database would not open, reading a copy - database is locked/);
    assert.deepEqual(readdirSync(path.join(sandbox.appData, "snapshot")), []);
  });

  test("when the copy cannot be read either the answer is the refusal and the log says so", () => {
    const sandbox = createSandbox();
    const directory = path.join(sandbox.userData, "Default", "EdgeJourneys");
    mkdirSync(directory, { recursive: true });
    writeFileSync(
      path.join(directory, "EdgeJourneys.db"),
      "this is not a database at all, just text padding".repeat(8)
    );
    const answer = journeysAnswer(sandbox);

    assert.equal(answer.ok, false);
    assert.match(answer.error, /^Edge's journeys database could not be read - /);
    assert.match(sandbox.log(), /journeys: could not be read - /);
  });

  test("a parse error is refused as it is and never triggers the copy", () => {
    const sandbox = withJourneys('{"journeys":[');

    assert.equal(
      journeysAnswer(sandbox).error,
      "Edge's journeys database could not be read - malformed JSON at offset 13"
    );
    assertNoCopy(sandbox);
  });

  test("a truncated unicode escape in the stored data is a refusal, not a crash", () => {
    assert.equal(journeysAnswer(withJourneys('{"language":"\\u12","journeys":[]}')).ok, true);
  });

  test("an abandoned copy directory is swept, a live one and one with no or an empty lease are left", () => {
    const sandbox = withJourneys();
    const root = path.join(sandbox.appData, "snapshot");
    mkdirSync(path.join(root, "starting"), { recursive: true });
    for (const [name, lease] of Object.entries({
      abandoned: spawnSync(process.execPath, ["-e", ""]).pid,
      alive: process.pid,
      leasing: ""
    })) {
      mkdirSync(path.join(root, name));
      writeFileSync(path.join(root, name, "reading"), String(lease));
    }
    const locker = lockJourneys(sandbox);
    journeysJson(sandbox);
    locker.close();

    assert.deepEqual(readdirSync(root).sort(), ["alive", "leasing", "starting"]);
  });
});

describe("the watch question: newestSnapshotTime", () => {
  test("the raw newest time_stamp as a bigint", () => {
    assert.equal(newestTime(withJourneys()), timeStampFor(SAMPLE_MILLISECONDS));
  });

  test("0n with no profile, no rows, or a database that will not read", () => {
    const sandbox = createSandbox();

    assert.equal(newestTime(sandbox), 0n);
    sandbox.writeJourneys();

    assert.equal(newestTime(sandbox), 0n);
    const locker = lockJourneys(sandbox);

    assert.equal(newestTime(sandbox), 0n);
    locker.close();
  });
});

describe("tips", () => {
  test("tips and language are passed through as raw text", () => {
    const sandbox = createSandbox();
    sandbox.writeTips({ text: '\uFEFF{"language":"en-US","tips":[ {"a":12345678901234567890} ]}' });

    assert.equal(
      tipsJson(sandbox),
      '{"version":"1","ok":true,"profile":"Default","language":"en-US","tips":[ {"a":12345678901234567890} ]}'
    );
  });

  test("a non-string language is null and a non-array tips is []", () => {
    const sandbox = createSandbox();
    sandbox.writeTips({ text: '{"language":5,"tips":{}}' });

    assert.equal(tipsJson(sandbox), '{"version":"1","ok":true,"profile":"Default","language":null,"tips":[]}');
  });

  test("no cache: the exact nothing-to-read answer", () => {
    assert.equal(
      tipsJson(createSandbox()),
      '{"version":"1","ok":false,"hasEdgeData":false,"error":"No Edge profile on this machine has cached any Copilot tips yet"}'
    );
  });

  test("a malformed cache is a refusal and a log line", () => {
    const sandbox = createSandbox();
    sandbox.writeTips({ text: '{"tips":[' });

    assert.equal(
      JSON.parse(tipsJson(sandbox)).error,
      "Edge's Copilot tips cache could not be read - malformed JSON at offset 9"
    );
    assert.match(sandbox.log(), /tips: could not be read - malformed JSON at offset 9/);
  });

  test("tipsCachedAt is the modified time, 0 with no file", () => {
    const sandbox = createSandbox();

    assert.equal(tipsTime(sandbox), 0);
    sandbox.writeTips({ modifiedSeconds: 1_700_000_000 });

    assert.equal(tipsTime(sandbox), 1_700_000_000_000);
  });
});
