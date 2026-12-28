import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

import { until } from "#test/until.ts";

import { ONE_PROFILE, START_MILLISECONDS, startPicker, TWO_PROFILES } from "./support/harness.ts";

type Picker = Awaited<ReturnType<typeof startPicker>>;

describe("the picker against fake profile ports", () => {
  let picker: Picker;

  function names() {
    const found = picker.uia({ action: "names" });
    assert.ok(Array.isArray(found));
    return found.map(String);
  }

  function untilNamed(text: string) {
    return until({
      describe: `a control named "${text}"`,
      probe: () => names().some(name => name.includes(text))
    });
  }

  before(async () => {
    picker = await startPicker();
    await until({
      describe: "the list",
      probe: () =>
        picker.uia({
          action: "exists",
          id: "profile-automatic"
        }) === true,
      timeoutMilliseconds: START_MILLISECONDS
    });
  });

  after(async () => {
    await picker.stop();
  });

  test("the first row and one row per profile are listed", () => {
    const shown = names();
    for (const text of ["Whichever profile I used last", "Person 1", "Work", "Edge profile", "Avi", "9.9.9"]) {
      assert.ok(shown.includes(text), `missing "${text}"`);
    }
  });

  test("choosing another profile writes it, and choosing it again writes nothing", () => {
    for (let i = 0; i < 2; i++) {
      picker.uia({
        action: "select",
        id: "profile-Profile 1"
      });
    }

    assert.deepEqual(picker.writes(), ["write Profile 1"]);
  });

  test("the first row clears the choice", () => {
    picker.uia({
      action: "select",
      id: "profile-automatic"
    });
    assert.deepEqual(picker.writes(), ["write Profile 1", "clear"]);
  });

  test("the author link opens the author url", () => {
    picker.uia({
      action: "invoke",
      id: "author-link"
    });
    assert.ok(picker.writes().includes("open https://avi12.com"));
  });

  test("a machine that drops to one profile empties the list and opens the notice", async () => {
    picker.setState({
      profiles: ONE_PROFILE,
      chosen: ""
    });
    await untilNamed("Nothing to choose");
    await until({
      describe: "the list to empty",
      probe: () => !names().includes("Work")
    });
  });

  test("a profile added later appears without reopening", async () => {
    picker.setState({
      profiles: TWO_PROFILES,
      chosen: ""
    });
    await untilNamed("Work");
  });
});
