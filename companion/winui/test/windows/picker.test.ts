import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

import { startPicker } from "./support/harness.ts";

type Picker = Awaited<ReturnType<typeof startPicker>>;

const TWO_PROFILES = [
  {
    directory: "Default",
    name: "Person 1"
  },
  {
    directory: "Profile 1",
    name: "Work"
  }
];

describe("the picker against fake profile ports", () => {
  let picker: Picker;

  function names() {
    const found = picker.uia({ action: "names" });
    assert.ok(Array.isArray(found));
    return found.map(String);
  }

  function untilNamed(text: string) {
    return picker.until({
      describe: `a control named "${text}"`,
      probe: () => names().some(name => name.includes(text))
    });
  }

  before(async () => {
    picker = await startPicker({
      profiles: TWO_PROFILES,
      chosen: "Default"
    });
    await picker.until({
      describe: "the list",
      probe: () =>
        picker.tryUia({
          action: "exists",
          id: "profile-automatic"
        }) === true,
      timeoutMilliseconds: picker.startMilliseconds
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
    picker.uia({
      action: "select",
      id: "profile-Profile 1"
    });
    picker.uia({
      action: "select",
      id: "profile-Profile 1"
    });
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
      profiles: [
        TWO_PROFILES[0] ?? {
          directory: "Default",
          name: "Person 1"
        }
      ],
      chosen: ""
    });
    await untilNamed("Nothing to choose");
    await picker.until({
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
