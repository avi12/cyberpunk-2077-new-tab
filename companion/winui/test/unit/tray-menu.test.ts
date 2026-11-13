import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

import { defaultProfile, resolveMenu } from "winui-svelte/tray/menu";

import { createTrayMenu, MENU_ICON_NAMES } from "#src/tray/tray-menu.ts";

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
  const lines = resolveMenu({
    items,
    profile: defaultProfile({ level: "full" })
  });
  return {
    items,
    lines,
    calls
  };
}

function lineOf({ lines, id }: { lines: ReturnType<typeof setUp>["lines"]; id: string }) {
  const line = lines.find(candidate => candidate.id === id);
  assert.ok(line, `${id} exists`);
  return line;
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

  test("status and version are greyed", () => {
    const { lines } = setUp();
    for (const id of ["status", "version"]) {
      const line = lineOf({
        lines,
        id
      });
      assert.ok("isEnabled" in line && line.isEnabled === false);
    }
  });

  test("the profiles row is there only when Edge has two or more profiles with Journeys", () => {
    const hidden = setUp({ isChoosable: false }).lines;
    const shown = lineOf({
      lines: setUp({ isChoosable: true }).lines,
      id: "profiles"
    });
    assert.equal(
      hidden.some(line => line.id === "profiles"),
      false
    );
    assert.ok("label" in shown);
    assert.equal(shown.label, "Open");
  });

  test("the Open row is the bold default item", () => {
    const line = lineOf({
      lines: setUp().lines,
      id: "profiles"
    });
    assert.ok("isBold" in line);
    assert.equal(line.isBold, true);
  });

  test("start with Windows is checked from the flag when Windows does not manage it", () => {
    const line = lineOf({
      lines: setUp({ isStarting: true }).lines,
      id: "startup"
    });
    assert.ok("isChecked" in line);
    assert.equal(line.isChecked, true);
  });

  test("when Windows manages it the label has an ellipsis and no check", () => {
    const line = lineOf({
      lines: setUp({
        isManaged: true,
        isStarting: true
      }).lines,
      id: "startup"
    });
    assert.ok("label" in line && "isChecked" in line);
    assert.equal(line.label, "Start with Windows…");
    assert.equal(line.isChecked, false);
  });

  test("each pickable line runs its action", () => {
    const { lines, calls } = setUp();
    for (const id of ["reconnect", "profiles", "logs", "startup", "author", "quit"]) {
      const line = lineOf({
        lines,
        id
      });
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
