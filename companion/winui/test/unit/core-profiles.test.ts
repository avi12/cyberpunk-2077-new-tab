import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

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

import { cleanUpLater } from "./cleanup.ts";
import { createSandbox, waitFor } from "./core-fixtures.ts";

const UNNAMED_DEFAULT = [
  {
    directory: "Default",
    name: "Default"
  }
];

function profiles(...directories: string[]) {
  return directories.map(directory => ({
    directory,
    name: directory
  }));
}

/** A sandbox whose Local State holds `cache`, with a journeys database for each of `withJourneys` */
function createProfiles({ cache, withJourneys = ["Default"] }: { cache: string; withJourneys?: string[] }) {
  const sandbox = createSandbox();
  for (const profile of withJourneys) {
    sandbox.writeJourneys({ profile });
  }

  writeFileSync(path.join(sandbox.userData, "Local State"), `{"profile":{"info_cache":${cache}}}`);

  return sandbox;
}

describe("profile names from Local State", () => {
  test("only profiles with a journeys database are listed, named as Edge names them", () => {
    const sandbox = createProfiles({
      cache: '{"Default":{"name":"Personal"},"Profile 1":{"name":"Work"},"Profile 2":{"name":"Empty"}}',
      withJourneys: ["Default", "Profile 1"]
    });
    mkdirSync(path.join(sandbox.userData, "Profile 2"));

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
  });

  test("a default name is replaced by the account first name when there is one", () => {
    const { location } = createProfiles({
      cache:
        '{"Default":{"name":"Profile 1","is_using_default_name":true,"edge_account_first_name":"Avi"},"Profile 1":{"name":"Profile 2","is_using_default_name":true,"edge_account_first_name":"  "}}',
      withJourneys: ["Default", "Profile 1"]
    });

    assert.deepEqual(
      profilesWithJourneys(location).map(item => item.name),
      ["Avi", "Profile 2"]
    );
  });

  test("a blank or missing name is the directory", () => {
    const { location } = createProfiles({ cache: '{"Default":{"name":"   "}}' });

    assert.deepEqual(profilesWithJourneys(location), UNNAMED_DEFAULT);
  });

  test("no Local State, or one that cannot be read, falls back to directories and logs", () => {
    const sandbox = createSandbox();
    sandbox.writeJourneys();

    assert.deepEqual(profilesWithJourneys(sandbox.location), UNNAMED_DEFAULT);
    writeFileSync(path.join(sandbox.userData, "Local State"), '{"profile":');

    assert.deepEqual(profilesWithJourneys(sandbox.location), UNNAMED_DEFAULT);
    assert.match(sandbox.log(), /profiles: names could not be read - malformed JSON/);
  });

  test("a User Data folder that is missing lists nothing", () => {
    const { location, root } = createSandbox();

    assert.deepEqual(
      profilesWithJourneys({
        ...location,
        userData: path.join(root, "none")
      }),
      []
    );
  });
});

describe("the profile choice", () => {
  test("isChoosable needs more than one profile", () => {
    assert.equal(isChoosable([]), false);
    assert.equal(isChoosable(profiles("Default")), false);
    assert.equal(isChoosable(profiles("Default", "Profile 1")), true);
  });

  test("write, read (trimmed) and clear, each with its log line", () => {
    const { appData, log } = createSandbox();
    const choiceFile = path.join(appData, "profile");

    assert.equal(readProfileChoice(appData), "");
    writeProfileChoice({
      profile: "Profile 1",
      directory: appData
    });

    assert.equal(readFileSync(choiceFile, "utf8"), "Profile 1");
    writeFileSync(choiceFile, "  Profile 1 \r\n");

    assert.equal(readProfileChoice(appData), "Profile 1");
    clearProfileChoice(appData);

    assert.equal(existsSync(choiceFile), false);
    assert.match(log(), / {2}profile choice: Profile 1\n/);
    assert.match(log(), / {2}profile choice: cleared - reading whichever profile Edge wrote to last\n/);
  });

  test("clearing with nothing stored says nothing", () => {
    const { appData } = createSandbox();
    clearProfileChoice(appData);

    assert.equal(existsSync(logFilePath(appData)), false);
  });

  for (const { name, stored, left = ["Default", "Profile 1"], settled } of [
    {
      name: "a choice among several profiles that still exists holds",
      stored: "Profile 1",
      settled: "Profile 1"
    },
    {
      name: "a choice for a profile that is gone is cleared and read as none",
      stored: "Profile 3",
      settled: ""
    },
    {
      name: "a choice when only one profile is left is cleared",
      stored: "Default",
      left: ["Default"],
      settled: ""
    },
    {
      name: "no stored choice settles to none without touching anything",
      stored: "",
      settled: ""
    }
  ]) {
    test(name, () => {
      const { appData } = createSandbox();
      if (stored) {
        writeProfileChoice({
          profile: stored,
          directory: appData
        });
      }

      assert.equal(
        settleProfileChoice({
          profiles: profiles(...left),
          directory: appData
        }),
        settled
      );
      assert.equal(readProfileChoice(appData), settled);
      assert.equal(existsSync(path.join(appData, "profile")), settled !== "");
    });
  }

  test("an unreadable choice file reads as none and logs", () => {
    const { appData, log } = createSandbox();
    mkdirSync(path.join(appData, "profile"));

    assert.equal(readProfileChoice(appData), "");
    assert.match(log(), /profile choice: could not be read - /);
  });
});

describe("watching for profiles to change", () => {
  function watchSandbox(settleMilliseconds = 60) {
    const sandbox = createSandbox();
    let calls = 0;
    const watching = watchProfiles({
      onChanged: () => calls++,
      ...sandbox.location,
      settleMilliseconds
    });
    function close() {
      watching?.close();
    }

    cleanUpLater(close);

    return {
      ...sandbox,
      calls: () => calls,
      close
    };
  }

  test("nothing to watch where there is no Edge folder", () => {
    const { location, root } = createSandbox();

    assert.equal(
      watchProfiles({
        onChanged() {},
        ...location,
        userData: path.join(root, "absent")
      }),
      undefined
    );
  });

  test("a profile directory created, a database created and Local State written each call back", async () => {
    const { userData, calls, writeJourneys } = watchSandbox();
    mkdirSync(path.join(userData, "Profile 4"));
    assert.equal(await waitFor(() => calls() === 1), true);
    writeJourneys({ profile: "Profile 4" });
    assert.equal(await waitFor(() => calls() === 2), true);
    writeFileSync(path.join(userData, "Local State"), "{}");
    writeFileSync(path.join(userData, "Local State"), "{ }");
    assert.equal(await waitFor(() => calls() >= 3), true);
  });

  test("a burst of events is one call after the quiet spell", async () => {
    const { userData, calls } = watchSandbox(150);
    for (let i = 1; i <= 5; i++) {
      mkdirSync(path.join(userData, `Profile ${i}`));
      await sleep(10);
    }

    assert.equal(calls(), 0);
    assert.equal(await waitFor(() => calls() === 1), true);
    await sleep(300);

    assert.equal(calls(), 1);
  });

  test("an unrelated file in User Data does not call back, and closing stops everything", async () => {
    const { userData, calls, close } = watchSandbox();
    writeFileSync(path.join(userData, "Variations"), "x");
    await sleep(300);

    assert.equal(calls(), 0);
    close();
    mkdirSync(path.join(userData, "Profile 7"));
    await sleep(300);

    assert.equal(calls(), 0);
  });
});
