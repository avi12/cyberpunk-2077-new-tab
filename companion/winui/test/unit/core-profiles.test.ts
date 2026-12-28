import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

import { isChoosable } from "#src/core/edge-profile.ts";
import { profilesWithJourneys } from "#src/core/edge-profiles.ts";
import { logFilePath } from "#src/core/log.ts";
import {
  clearProfileChoice,
  readProfileChoice,
  settleProfileChoice,
  writeProfileChoice
} from "#src/core/profile-choice.ts";
import { watchProfiles } from "#src/core/profile-watch.ts";

import { createSandbox, sleep, waitFor, writeJourneysDatabase } from "./core-fixtures.ts";

function profile(directory: string) {
  return {
    directory,
    name: directory
  };
}

function writeLocalState({ userData, cache }: { userData: string; cache: string }) {
  writeFileSync(path.join(userData, "Local State"), `{"profile":{"info_cache":${cache}}}`);
}

describe("profile names from Local State", () => {
  test("only profiles with a journeys database are listed, named as Edge names them", () => {
    const sandbox = createSandbox();
    writeJourneysDatabase({
      userData: sandbox.userData,
      profile: "Default",
      rows: []
    });
    writeJourneysDatabase({
      userData: sandbox.userData,
      profile: "Profile 1",
      rows: []
    });
    mkdirSync(path.join(sandbox.userData, "Profile 2"));
    writeLocalState({
      userData: sandbox.userData,
      cache: '{"Default":{"name":"Personal"},"Profile 1":{"name":"Work"},"Profile 2":{"name":"Empty"}}'
    });

    assert.deepEqual(profilesWithJourneys(sandbox.location), [
      {
        directory: "Default",
        name: "Personal"
      },
      {
        directory: "Profile 1",
        name: "Work"
      }
    ]);
    sandbox.dispose();
  });

  test("a default name is replaced by the account first name when there is one", () => {
    const sandbox = createSandbox();
    writeJourneysDatabase({
      userData: sandbox.userData,
      profile: "Default",
      rows: []
    });
    writeJourneysDatabase({
      userData: sandbox.userData,
      profile: "Profile 1",
      rows: []
    });
    writeLocalState({
      userData: sandbox.userData,
      cache:
        '{"Default":{"name":"Profile 1","is_using_default_name":true,"edge_account_first_name":"Avi"},"Profile 1":{"name":"Profile 2","is_using_default_name":true,"edge_account_first_name":"  "}}'
    });

    assert.deepEqual(
      profilesWithJourneys(sandbox.location).map(item => item.name),
      ["Avi", "Profile 2"]
    );
    sandbox.dispose();
  });

  test("a blank or missing name is the directory", () => {
    const sandbox = createSandbox();
    writeJourneysDatabase({
      userData: sandbox.userData,
      profile: "Default",
      rows: []
    });
    writeLocalState({
      userData: sandbox.userData,
      cache: '{"Default":{"name":"   "}}'
    });

    assert.deepEqual(profilesWithJourneys(sandbox.location), [
      {
        directory: "Default",
        name: "Default"
      }
    ]);
    sandbox.dispose();
  });

  test("no Local State, or one that cannot be read, falls back to directories and logs", () => {
    const sandbox = createSandbox();
    writeJourneysDatabase({
      userData: sandbox.userData,
      profile: "Default",
      rows: []
    });

    assert.deepEqual(profilesWithJourneys(sandbox.location), [
      {
        directory: "Default",
        name: "Default"
      }
    ]);
    writeFileSync(path.join(sandbox.userData, "Local State"), '{"profile":');

    assert.deepEqual(profilesWithJourneys(sandbox.location), [
      {
        directory: "Default",
        name: "Default"
      }
    ]);
    assert.match(
      readFileSync(logFilePath(sandbox.appData), "utf8"),
      /profiles: names could not be read - malformed JSON/
    );
    sandbox.dispose();
  });

  test("a User Data folder that is missing lists nothing", () => {
    const sandbox = createSandbox();

    assert.deepEqual(
      profilesWithJourneys({
        userData: path.join(sandbox.root, "none"),
        appDataDirectory: sandbox.appData
      }),
      []
    );
    sandbox.dispose();
  });
});

describe("the profile choice", () => {
  test("isChoosable needs more than one profile", () => {
    assert.equal(isChoosable([]), false);
    assert.equal(isChoosable([profile("Default")]), false);
    assert.equal(isChoosable([profile("Default"), profile("Profile 1")]), true);
  });

  test("write, read (trimmed) and clear, each with its log line", () => {
    const sandbox = createSandbox();

    assert.equal(readProfileChoice(sandbox.appData), "");
    writeProfileChoice({
      profile: "Profile 1",
      directory: sandbox.appData
    });

    assert.equal(readFileSync(path.join(sandbox.appData, "profile"), "utf8"), "Profile 1");
    writeFileSync(path.join(sandbox.appData, "profile"), "  Profile 1 \r\n");

    assert.equal(readProfileChoice(sandbox.appData), "Profile 1");
    clearProfileChoice(sandbox.appData);

    assert.equal(existsSync(path.join(sandbox.appData, "profile")), false);
    const log = readFileSync(logFilePath(sandbox.appData), "utf8");

    assert.match(log, / {2}profile choice: Profile 1\n/);
    assert.match(log, / {2}profile choice: cleared - reading whichever profile Edge wrote to last\n/);
    sandbox.dispose();
  });

  test("clearing with nothing stored says nothing", () => {
    const sandbox = createSandbox();
    clearProfileChoice(sandbox.appData);

    assert.equal(existsSync(logFilePath(sandbox.appData)), false);
    sandbox.dispose();
  });

  test("a choice among several profiles that still exists holds", () => {
    const sandbox = createSandbox();
    writeProfileChoice({
      profile: "Profile 1",
      directory: sandbox.appData
    });

    assert.equal(
      settleProfileChoice({
        profiles: [profile("Default"), profile("Profile 1")],
        directory: sandbox.appData
      }),
      "Profile 1"
    );
    assert.equal(readProfileChoice(sandbox.appData), "Profile 1");
    sandbox.dispose();
  });

  test("a choice for a profile that is gone is cleared and read as none", () => {
    const sandbox = createSandbox();
    writeProfileChoice({
      profile: "Profile 3",
      directory: sandbox.appData
    });

    assert.equal(
      settleProfileChoice({
        profiles: [profile("Default"), profile("Profile 1")],
        directory: sandbox.appData
      }),
      ""
    );
    assert.equal(readProfileChoice(sandbox.appData), "");
    sandbox.dispose();
  });

  test("a choice when only one profile is left is cleared", () => {
    const sandbox = createSandbox();
    writeProfileChoice({
      profile: "Default",
      directory: sandbox.appData
    });

    assert.equal(
      settleProfileChoice({
        profiles: [profile("Default")],
        directory: sandbox.appData
      }),
      ""
    );
    assert.equal(existsSync(path.join(sandbox.appData, "profile")), false);
    sandbox.dispose();
  });

  test("no stored choice settles to none without touching anything", () => {
    const sandbox = createSandbox();

    assert.equal(
      settleProfileChoice({
        profiles: [profile("Default"), profile("Profile 1")],
        directory: sandbox.appData
      }),
      ""
    );
    sandbox.dispose();
  });

  test("an unreadable choice file reads as none and logs", () => {
    const sandbox = createSandbox();
    mkdirSync(path.join(sandbox.appData, "profile"));

    assert.equal(readProfileChoice(sandbox.appData), "");
    assert.match(readFileSync(logFilePath(sandbox.appData), "utf8"), /profile choice: could not be read - /);
    sandbox.dispose();
  });
});

describe("watching for profiles to change", () => {
  const settleMilliseconds = 60;

  test("nothing to watch where there is no Edge folder", () => {
    const sandbox = createSandbox();

    assert.equal(
      watchProfiles({
        onChanged() {},
        userData: path.join(sandbox.root, "absent"),
        appDataDirectory: sandbox.appData
      }),
      undefined
    );
    sandbox.dispose();
  });

  test("a profile directory created, a database created and Local State written each call back", async () => {
    const sandbox = createSandbox();
    let calls = 0;
    const watching = watchProfiles({
      onChanged: () => calls++,
      ...sandbox.location,
      settleMilliseconds
    });

    mkdirSync(path.join(sandbox.userData, "Profile 4"));
    assert.equal(await waitFor({ isDone: () => calls === 1 }), true);
    writeJourneysDatabase({
      userData: sandbox.userData,
      profile: "Profile 4",
      rows: []
    });
    assert.equal(await waitFor({ isDone: () => calls === 2 }), true);
    writeFileSync(path.join(sandbox.userData, "Local State"), "{}");
    writeFileSync(path.join(sandbox.userData, "Local State"), "{ }");
    assert.equal(await waitFor({ isDone: () => calls >= 3 }), true);
    watching?.close();
    sandbox.dispose();
  });

  test("a burst of events is one call after the quiet spell", async () => {
    const sandbox = createSandbox();
    let calls = 0;
    const watching = watchProfiles({
      onChanged: () => calls++,
      ...sandbox.location,
      settleMilliseconds: 150
    });
    for (let i = 1; i <= 5; i++) {
      mkdirSync(path.join(sandbox.userData, `Profile ${i}`));
      await sleep(10);
    }

    assert.equal(calls, 0);
    assert.equal(await waitFor({ isDone: () => calls === 1 }), true);
    await sleep(300);

    assert.equal(calls, 1);
    watching?.close();
    sandbox.dispose();
  });

  test("an unrelated file in User Data does not call back, and closing stops everything", async () => {
    const sandbox = createSandbox();
    let calls = 0;
    const watching = watchProfiles({
      onChanged: () => calls++,
      ...sandbox.location,
      settleMilliseconds
    });
    writeFileSync(path.join(sandbox.userData, "Variations"), "x");
    await sleep(300);

    assert.equal(calls, 0);
    watching?.close();
    mkdirSync(path.join(sandbox.userData, "Profile 7"));
    await sleep(300);

    assert.equal(calls, 0);
    sandbox.dispose();
  });
});
