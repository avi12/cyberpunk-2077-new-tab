import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, test } from "node:test";

import { newestSnapshotTime, readJourneys } from "#src/core/journeys.ts";
import { logFilePath } from "#src/core/log.ts";
import { readTips, tipsCachedAt } from "#src/core/tips.ts";

import {
  createSandbox,
  setModifiedTime,
  timeStampFor,
  writeJourneysDatabase,
  writeTipsCache
} from "./core-fixtures.ts";

const OPTIONS = {
  version: "1",
  isStoreBuild: false
};

const SAMPLE_MILLISECONDS = 1_700_000_000_123n;

function parse(answer: { toJson(options: typeof OPTIONS): string }) {
  return JSON.parse(answer.toJson(OPTIONS));
}

function logOf(directory: string) {
  const file = logFilePath(directory);

  return existsSync(file) ? readFileSync(file, "utf8") : "";
}

function withJourneys(journeysData = '{"journeys":[{"id":1}]}') {
  const sandbox = createSandbox();
  writeJourneysDatabase({
    userData: sandbox.userData,
    profile: "Default",
    rows: [
      {
        timeStamp: timeStampFor(SAMPLE_MILLISECONDS),
        journeysData
      }
    ]
  });

  return sandbox;
}

describe("DB profile resolution", () => {
  test("a named profile with a database is the one read", () => {
    const sandbox = withJourneys();
    writeJourneysDatabase({
      userData: sandbox.userData,
      profile: "Profile 1",
      rows: [
        {
          timeStamp: 5n,
          journeysData: '{"journeys":[2]}'
        }
      ]
    });

    assert.equal(
      parse(
        readJourneys({
          profile: "Profile 1",
          location: sandbox.location
        })
      ).profile,
      "Profile 1"
    );
    sandbox.dispose();
  });

  test("a name with no database falls back to the newest profile by modified time", () => {
    const sandbox = createSandbox();
    const older = writeJourneysDatabase({
      userData: sandbox.userData,
      profile: "Default",
      rows: []
    });
    const newer = writeJourneysDatabase({
      userData: sandbox.userData,
      profile: "Profile 2",
      rows: []
    });
    setModifiedTime({
      file: older,
      seconds: 1_700_000_000
    });
    setModifiedTime({
      file: newer,
      seconds: 1_700_000_100
    });

    assert.equal(
      parse(
        readJourneys({
          profile: "Missing",
          location: sandbox.location
        })
      ).profile,
      "Profile 2"
    );
    assert.equal(
      parse(
        readJourneys({
          profile: "",
          location: sandbox.location
        })
      ).profile,
      "Profile 2"
    );
    sandbox.dispose();
  });

  test("a modified-time tie keeps the first profile listed (strictly greater wins)", () => {
    const sandbox = createSandbox();
    const first = writeJourneysDatabase({
      userData: sandbox.userData,
      profile: "Default",
      rows: []
    });
    const second = writeJourneysDatabase({
      userData: sandbox.userData,
      profile: "Profile 1",
      rows: []
    });
    setModifiedTime({
      file: first,
      seconds: 1_700_000_000
    });
    setModifiedTime({
      file: second,
      seconds: 1_700_000_000
    });

    assert.equal(
      parse(
        readJourneys({
          profile: "",
          location: sandbox.location
        })
      ).profile,
      "Default"
    );
    sandbox.dispose();
  });

  test("only Default and Profile <digits> are profiles", () => {
    const sandbox = createSandbox();
    for (const profile of ["Guest Profile", "System Profile", "Profile ", "Profile x", "profile 1", "Profile 1 copy"]) {
      writeJourneysDatabase({
        userData: sandbox.userData,
        profile,
        rows: []
      });
    }

    assert.equal(
      parse(
        readJourneys({
          profile: "",
          location: sandbox.location
        })
      ).hasEdgeData,
      false
    );
    writeJourneysDatabase({
      userData: sandbox.userData,
      profile: "Profile 12",
      rows: []
    });

    assert.equal(
      parse(
        readJourneys({
          profile: "",
          location: sandbox.location
        })
      ).profile,
      "Profile 12"
    );
    sandbox.dispose();
  });

  test("the stored choice is used when no profile is named, and ignored when its file is gone", () => {
    const sandbox = withJourneys();
    writeJourneysDatabase({
      userData: sandbox.userData,
      profile: "Profile 1",
      rows: []
    });

    assert.equal(
      parse(
        readJourneys({
          profile: "",
          location: {
            ...sandbox.location,
            choice: () => "Profile 1"
          }
        })
      ).profile,
      "Profile 1"
    );
    assert.equal(
      parse(
        readJourneys({
          profile: "",
          location: {
            ...sandbox.location,
            choice: () => "Profile 9"
          }
        })
      ).ok,
      true
    );
    sandbox.dispose();
  });

  test("the choice file in the app data directory is read when no choice is injected", () => {
    const sandbox = withJourneys();
    writeJourneysDatabase({
      userData: sandbox.userData,
      profile: "Profile 1",
      rows: []
    });
    writeFileSync(path.join(sandbox.appData, "profile"), "Profile 1\r\n");

    assert.equal(
      parse(
        readJourneys({
          profile: "",
          location: sandbox.location
        })
      ).profile,
      "Profile 1"
    );
    sandbox.dispose();
  });
});

describe("DB the read", () => {
  test("the newest row by time_stamp is read, with its time as ISO milliseconds", () => {
    const sandbox = createSandbox();
    writeJourneysDatabase({
      userData: sandbox.userData,
      profile: "Default",
      rows: [
        {
          timeStamp: timeStampFor(1_600_000_000_000n),
          journeysData: '{"journeys":["old"]}'
        },
        {
          timeStamp: timeStampFor(SAMPLE_MILLISECONDS),
          journeysData: '{"journeys":["new"]}'
        }
      ]
    });
    const answer = parse(
      readJourneys({
        profile: "",
        location: sandbox.location
      })
    );

    assert.deepEqual(answer.journeys, ["new"]);
    assert.equal(answer.snapshotTime, "2023-11-14T22:13:20.123Z");
    sandbox.dispose();
  });

  test("a time_stamp above 2^53 keeps its millisecond", () => {
    const stamp = timeStampFor(SAMPLE_MILLISECONDS);

    assert.ok(stamp > BigInt(Number.MAX_SAFE_INTEGER));
    const sandbox = withJourneys();

    assert.equal(
      parse(
        readJourneys({
          profile: "",
          location: sandbox.location
        })
      ).snapshotTime,
      "2023-11-14T22:13:20.123Z"
    );
    sandbox.dispose();
  });

  test("microseconds truncate toward the millisecond", () => {
    const sandbox = createSandbox();
    writeJourneysDatabase({
      userData: sandbox.userData,
      profile: "Default",
      rows: [
        {
          timeStamp: timeStampFor(SAMPLE_MILLISECONDS) + 999n,
          journeysData: '{"journeys":[]}'
        }
      ]
    });

    assert.equal(
      parse(
        readJourneys({
          profile: "",
          location: sandbox.location
        })
      ).snapshotTime,
      "2023-11-14T22:13:20.123Z"
    );
    sandbox.dispose();
  });

  test("JS the journeys array is the original text, numbers and spacing untouched", () => {
    const sandbox = withJourneys('{"x":1,"journeys" : [ {"id":12345678901234567890,"n":1.50,"e":1E3} ] }');
    const text = readJourneys({
      profile: "",
      location: sandbox.location
    }).toJson(OPTIONS);

    assert.ok(text.includes('"journeys":[ {"id":12345678901234567890,"n":1.50,"e":1E3} ]'));
    sandbox.dispose();
  });

  test("no rows is ok with journeys [] and a null snapshot time", () => {
    const sandbox = createSandbox();
    writeJourneysDatabase({
      userData: sandbox.userData,
      profile: "Default",
      rows: []
    });

    assert.equal(
      readJourneys({
        profile: "",
        location: sandbox.location
      }).toJson(OPTIONS),
      '{"version":"1","ok":true,"profile":"Default","journeys":[],"snapshotTime":null}'
    );
    sandbox.dispose();
  });

  test("a stored value whose journeys is not an array becomes []", () => {
    const sandbox = withJourneys('{"journeys":{"a":1}}');

    assert.deepEqual(
      parse(
        readJourneys({
          profile: "",
          location: sandbox.location
        })
      ).journeys,
      []
    );
    sandbox.dispose();
  });

  test("no profile has a database: the exact nothing-to-read answer", () => {
    const sandbox = createSandbox();

    assert.equal(
      readJourneys({
        profile: "",
        location: sandbox.location
      }).toJson(OPTIONS),
      '{"version":"1","ok":false,"hasEdgeData":false,"error":"No Edge profile on this machine has generated any journeys yet"}'
    );
    sandbox.dispose();
  });

  test("a missing User Data folder is nothing to read, not a crash", () => {
    const sandbox = createSandbox();

    assert.equal(
      parse(
        readJourneys({
          profile: "",
          location: {
            appDataDirectory: sandbox.appData,
            userData: path.join(sandbox.root, "absent")
          }
        })
      ).hasEdgeData,
      false
    );
    sandbox.dispose();
  });
});

describe("and DB-13 live read, copy fallback and errors", () => {
  test("the live file is read read-only, without a copy", () => {
    const sandbox = withJourneys();
    readJourneys({
      profile: "",
      location: sandbox.location
    });

    assert.equal(existsSync(path.join(sandbox.appData, "snapshot")), false);
    assert.equal(logOf(sandbox.appData).includes("reading a copy"), false);
    sandbox.dispose();
  });

  test("a live database that will not read falls back to a copy, logs why, and removes the copy", () => {
    const sandbox = withJourneys();
    const file = path.join(sandbox.userData, "Default", "EdgeJourneys", "EdgeJourneys.db");
    const locker = new DatabaseSync(file);
    locker.exec("BEGIN EXCLUSIVE");
    const answer = parse(
      readJourneys({
        profile: "",
        location: sandbox.location
      })
    );
    locker.close();

    assert.deepEqual(answer.journeys, [{ id: 1 }]);
    assert.match(
      logOf(sandbox.appData),
      /journeys: the live database would not open, reading a copy - database is locked/
    );
    assert.deepEqual(readdirSync(path.join(sandbox.appData, "snapshot")), []);
    sandbox.dispose();
  });

  test("when the copy cannot be read either the answer is the refusal and the log says so", () => {
    const sandbox = createSandbox();
    const directory = path.join(sandbox.userData, "Default", "EdgeJourneys");
    mkdirSync(directory, { recursive: true });
    writeFileSync(
      path.join(directory, "EdgeJourneys.db"),
      "this is not a database at all, just text padding".repeat(8)
    );
    const answer = parse(
      readJourneys({
        profile: "",
        location: sandbox.location
      })
    );

    assert.equal(answer.ok, false);
    assert.match(answer.error, /^Edge's journeys database could not be read - /);
    assert.match(logOf(sandbox.appData), /journeys: could not be read - /);
    sandbox.dispose();
  });

  test("a parse error is refused as it is and never triggers the copy", () => {
    const sandbox = withJourneys('{"journeys":[');
    const answer = parse(
      readJourneys({
        profile: "",
        location: sandbox.location
      })
    );

    assert.equal(answer.error, "Edge's journeys database could not be read - malformed JSON at offset 13");
    assert.equal(logOf(sandbox.appData).includes("reading a copy"), false);
    assert.equal(existsSync(path.join(sandbox.appData, "snapshot")), false);
    sandbox.dispose();
  });

  test("a truncated unicode escape in the stored data is a refusal, not a crash", () => {
    const sandbox = withJourneys('{"language":"\\u12","journeys":[]}');

    assert.equal(
      parse(
        readJourneys({
          profile: "",
          location: sandbox.location
        })
      ).ok,
      true
    );
    sandbox.dispose();
  });

  test("an abandoned copy directory is swept, a live one and one with no lease are left", () => {
    const sandbox = withJourneys();
    const root = path.join(sandbox.appData, "snapshot");
    const dead = spawnSync(process.execPath, ["-e", ""]).pid;
    mkdirSync(path.join(root, "starting"), { recursive: true });
    for (const [name, lease] of [
      ["abandoned", String(dead)],
      ["alive", String(process.pid)]
    ]) {
      mkdirSync(path.join(root, String(name)), { recursive: true });
      writeFileSync(path.join(root, String(name), "reading"), String(lease));
    }
    const locker = new DatabaseSync(path.join(sandbox.userData, "Default", "EdgeJourneys", "EdgeJourneys.db"));
    locker.exec("BEGIN EXCLUSIVE");
    readJourneys({
      profile: "",
      location: sandbox.location
    });
    locker.close();

    assert.deepEqual(readdirSync(root).sort(), ["alive", "starting"]);
    sandbox.dispose();
  });
});

describe("the watch question: newestSnapshotTime", () => {
  test("the raw newest time_stamp as a bigint", () => {
    const sandbox = withJourneys();

    assert.equal(
      newestSnapshotTime({
        profile: "",
        location: sandbox.location
      }),
      timeStampFor(SAMPLE_MILLISECONDS)
    );
    sandbox.dispose();
  });

  test("0n with no profile, no rows, or a database that will not read", () => {
    const sandbox = createSandbox();

    assert.equal(
      newestSnapshotTime({
        profile: "",
        location: sandbox.location
      }),
      0n
    );
    writeJourneysDatabase({
      userData: sandbox.userData,
      profile: "Default",
      rows: []
    });

    assert.equal(
      newestSnapshotTime({
        profile: "",
        location: sandbox.location
      }),
      0n
    );
    const locker = new DatabaseSync(path.join(sandbox.userData, "Default", "EdgeJourneys", "EdgeJourneys.db"));
    locker.exec("BEGIN EXCLUSIVE");

    assert.equal(
      newestSnapshotTime({
        profile: "",
        location: sandbox.location
      }),
      0n
    );
    locker.close();
    sandbox.dispose();
  });
});

describe("tips", () => {
  test("tips and language are passed through as raw text", () => {
    const sandbox = createSandbox();
    writeTipsCache({
      userData: sandbox.userData,
      profile: "Default",
      text: '\uFEFF{"language":"en-US","tips":[ {"a":12345678901234567890} ]}'
    });

    assert.equal(
      readTips({
        profile: "",
        location: sandbox.location
      }).toJson(OPTIONS),
      '{"version":"1","ok":true,"profile":"Default","language":"en-US","tips":[ {"a":12345678901234567890} ]}'
    );
    sandbox.dispose();
  });

  test("a non-string language is null and a non-array tips is []", () => {
    const sandbox = createSandbox();
    writeTipsCache({
      userData: sandbox.userData,
      profile: "Default",
      text: '{"language":5,"tips":{}}'
    });

    assert.equal(
      readTips({
        profile: "",
        location: sandbox.location
      }).toJson(OPTIONS),
      '{"version":"1","ok":true,"profile":"Default","language":null,"tips":[]}'
    );
    sandbox.dispose();
  });

  test("no cache: the exact nothing-to-read answer", () => {
    const sandbox = createSandbox();

    assert.equal(
      readTips({
        profile: "",
        location: sandbox.location
      }).toJson(OPTIONS),
      '{"version":"1","ok":false,"hasEdgeData":false,"error":"No Edge profile on this machine has cached any Copilot tips yet"}'
    );
    sandbox.dispose();
  });

  test("a malformed cache is a refusal and a log line", () => {
    const sandbox = createSandbox();
    writeTipsCache({
      userData: sandbox.userData,
      profile: "Default",
      text: '{"tips":['
    });
    const answer = parse(
      readTips({
        profile: "",
        location: sandbox.location
      })
    );

    assert.equal(answer.error, "Edge's Copilot tips cache could not be read - malformed JSON at offset 9");
    assert.match(logOf(sandbox.appData), /tips: could not be read - malformed JSON at offset 9/);
    sandbox.dispose();
  });

  test("tipsCachedAt is the modified time, 0 with no file", () => {
    const sandbox = createSandbox();

    assert.equal(
      tipsCachedAt({
        profile: "",
        location: sandbox.location
      }),
      0
    );
    const file = writeTipsCache({
      userData: sandbox.userData,
      profile: "Default",
      text: "{}"
    });
    setModifiedTime({
      file,
      seconds: 1_700_000_000
    });

    assert.equal(
      tipsCachedAt({
        profile: "",
        location: sandbox.location
      }),
      1_700_000_000_000
    );
    sandbox.dispose();
  });
});
