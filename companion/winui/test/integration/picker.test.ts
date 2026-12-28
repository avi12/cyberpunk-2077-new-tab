import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, before, describe, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

import { PICKER_PIPE_NAME } from "#src/app/picker-guard.ts";
import { IDENTITY } from "#src/core/identity.ts";
import { createPresence } from "#src/core/presence.ts";
import { PROFILE_CHOICE_FILE_NAME } from "#src/core/profile-choice.ts";
import { STEP_MILLISECONDS, until } from "#test/until.ts";
import { runWindowScript, uia } from "#test/windows/support/uia.ts";

import { localState } from "./sandbox.ts";

const PROJECT_ROOT = path.join(import.meta.dirname, "..", "..");
const BUNDLE = path.join(PROJECT_ROOT, "dist-app", "main.js");
const WINDOW_SCRIPT = path.join(import.meta.dirname, "window-state.ps1");
const NODE_FLAGS = ["--disable-warning=ExperimentalWarning"];
const WAIT_MILLISECONDS = 120_000;

const sandboxes: string[] = [];
const started: ReturnType<typeof spawn>[] = [];

function sandboxWith(profiles: readonly string[]) {
  const root = mkdtempSync(path.join(tmpdir(), "cyber-picker-it-"));
  sandboxes.push(root);
  const localAppData = path.join(root, "local");
  const userData = path.join(localAppData, "Microsoft", "Edge", "User Data");
  const infoCache: Record<string, { name: string }> = {};
  for (const directory of profiles) {
    const folder = path.join(userData, directory, "EdgeJourneys");
    mkdirSync(folder, { recursive: true });
    const database = new DatabaseSync(path.join(folder, "EdgeJourneys.db"));
    database.exec("CREATE TABLE journeys (id INTEGER PRIMARY KEY, title TEXT)");
    database.close();
    infoCache[directory] = { name: directory };
  }

  writeFileSync(path.join(userData, "Local State"), localState(infoCache));
  return {
    localAppData,
    choiceFile: path.join(localAppData, IDENTITY.appDataFolder, PROFILE_CHOICE_FILE_NAME)
  };
}

function startPicker(localAppData: string) {
  const child = spawn(process.execPath, [...NODE_FLAGS, BUNDLE, "profiles"], {
    env: {
      ...process.env,
      LOCALAPPDATA: localAppData,
      WINUI_SVELTE_BACKGROUND: "1"
    },
    stdio: ["ignore", "ignore", "inherit"],
    windowsHide: true
  });
  started.push(child);
  const exited = new Promise<number | null>(resolve => child.once("exit", resolve));
  return {
    child,
    windowAction: (action: string) =>
      runWindowScript({
        script: WINDOW_SCRIPT,
        pid: child.pid,
        action
      }),
    uia: (action: Omit<Parameters<typeof uia>[0], "pid">) =>
      uia({
        ...action,
        pid: child.pid
      }),
    endsWithin: (milliseconds: number) => Promise.race([exited, sleep(milliseconds, "still running")])
  };
}

describe("the picker as the built bundle", () => {
  before(async () => {
    const openPicker = createPresence({ pipeName: PICKER_PIPE_NAME });
    assert.equal(
      await openPicker.isRunning(),
      false,
      "a picker is already open on this machine; close it and run again"
    );
    execFileSync("bun", ["run", "build"], {
      cwd: PROJECT_ROOT,
      stdio: "ignore"
    });
  });

  after(() => {
    for (const child of started) {
      child.kill();
    }

    for (const root of sandboxes) {
      rmSync(root, {
        recursive: true,
        force: true
      });
    }
  });

  test("choosing writes the profile file, the first row removes it, a second launch focuses the first", async () => {
    const { localAppData, choiceFile } = sandboxWith(["Default", "Profile 1"]);
    const first = startPicker(localAppData);
    await until({
      describe: "the list",
      probe: () =>
        first.uia({
          action: "exists",
          id: "profile-automatic"
        }) === true,
      timeoutMilliseconds: WAIT_MILLISECONDS
    });

    first.uia({
      action: "select",
      id: "profile-Profile 1"
    });
    await until({
      describe: "the choice file",
      probe: () => existsSync(choiceFile)
    });
    assert.equal(readFileSync(choiceFile, "utf8").trim(), "Profile 1");

    first.uia({
      action: "select",
      id: "profile-automatic"
    });
    await until({
      describe: "the choice file to go",
      probe: () => !existsSync(choiceFile)
    });

    first.windowAction("minimize");
    assert.equal(first.windowAction("read"), "Minimized");
    const second = startPicker(localAppData);
    assert.equal(await second.endsWithin(STEP_MILLISECONDS), 0);
    assert.equal(second.windowAction("count"), "0");
    await until({
      describe: "the first window to come forward",
      probe: () => first.windowAction("read") !== "Minimized"
    });
    assert.equal(first.windowAction("count"), "1");
    assert.equal(first.child.exitCode, null);

    first.windowAction("close");
    assert.equal(await first.endsWithin(STEP_MILLISECONDS), 0);
  });

  test("with one profile the process exits without a window", async () => {
    const only = startPicker(sandboxWith(["Default"]).localAppData);
    assert.equal(await only.endsWithin(WAIT_MILLISECONDS), 0);
  });
});
