import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

import { createTrayMenu, MENU_ICON_NAMES } from "#src/tray/tray-menu.ts";
import { menuLines } from "#test/menu-lines.ts";

const ICON_DIRECTORY = path.join(import.meta.dirname, "..", "..", "assets", "tray");

function setUp({ isChoosable = true, isManaged = false, isStarting = false } = {}) {
  const calls: string[] = [];
  const items = createTrayMenu({
    status: () => "connected",
    version: "1.2.3",
    isProfileChoiceOffered: () => isChoosable,
    isStartManagedByWindows: () => isManaged,
    isStartingWithWindows: () => isStarting,
    iconDirectory: ICON_DIRECTORY,
    reconnect: () => calls.push("reconnect"),
    openProfiles: () => calls.push("profiles"),
    openLogs: () => calls.push("logs"),
    toggleStartup: () => calls.push("startup"),
    openAuthor: () => calls.push("author"),
    quit: () => calls.push("quit")
  });
  const lines = menuLines(items);
  return {
    items,
    lines,
    calls,
    line(id: string) {
      const line = lines.find(candidate => candidate.id === id);
      assert.ok(line, `${id} exists`);
      return line;
    }
  };
}

describe("the tray menu", () => {
  test("order and labels", () => {
    const { lines } = setUp();
    const shown = lines.map(line => ("label" in line ? line.label : "-"));
    assert.deepEqual(shown, [
      "connected",
      "-",
      "Reconnect to Edge",
      "Open",
      "Open logs",
      "Start with Windows",
      "-",
      "Version: 1.2.3",
      "Author: Avi",
      "-",
      "Quit"
    ]);
  });

  test("the profiles row is there only when Edge has two or more profiles with Journeys", () => {
    assert.equal(
      setUp({ isChoosable: false }).lines.some(line => line.id === "profiles"),
      false
    );
  });

  for (const { name, id, line, ...options } of [
    {
      name: "status is greyed",
      id: "status",
      line: {
        isEnabled: false
      }
    },
    {
      name: "version is greyed",
      id: "version",
      line: {
        isEnabled: false
      }
    },
    {
      name: "the Open row is the bold default item",
      id: "profiles",
      line: {
        label: "Open",
        isBold: true
      }
    },
    {
      name: "start with Windows is checked from the flag when Windows does not manage it",
      isStarting: true,
      id: "startup",
      line: {
        isChecked: true
      }
    },
    {
      name: "when Windows manages it the label has an ellipsis and no check",
      isManaged: true,
      isStarting: true,
      id: "startup",
      line: {
        label: "Start with Windows…",
        isChecked: false
      }
    }
  ]) {
    test(name, () => {
      assert.partialDeepStrictEqual(setUp(options).line(id), line);
    });
  }

  test("each pickable line runs its action", () => {
    const { line: lineOf, calls } = setUp();
    for (const id of ["reconnect", "profiles", "logs", "startup", "author", "quit"]) {
      const line = lineOf(id);
      assert.ok("select" in line);
      line.select();
    }

    assert.deepEqual(calls, ["reconnect", "profiles", "logs", "startup", "author", "quit"]);
  });

  test("every line has an icon and every icon file exists", () => {
    const { items } = setUp();
    const iconed = items.filter(item => "icon" in item && item.icon !== undefined);
    assert.equal(iconed.length, MENU_ICON_NAMES.length);
    for (const name of MENU_ICON_NAMES) {
      const file = path.join(ICON_DIRECTORY, `${name}.png`);
      assert.ok(existsSync(file), `missing ${file}`);
    }
  });
});
