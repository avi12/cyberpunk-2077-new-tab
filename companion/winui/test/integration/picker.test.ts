import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, before, describe, test } from "node:test";

import { PICKER_PIPE_NAME } from "../../src/app/picker-guard.ts";
import { IDENTITY } from "../../src/core/identity.ts";
import { PROFILE_CHOICE_FILE_NAME } from "../../src/core/profile-choice.ts";
import { localState } from "./sandbox.ts";

const PROJECT_ROOT = path.join(import.meta.dirname, "..", "..");
const BUNDLE = path.join(PROJECT_ROOT, "dist-app", "main.js");
const UIA_SCRIPT = path.join(PROJECT_ROOT, "test", "windows", "support", "uia.ps1");
const WINDOW_SCRIPT = path.join(import.meta.dirname, "window-state.ps1");
const NODE_FLAGS = ["--disable-warning=ExperimentalWarning"];
const WAIT_MILLISECONDS = 120_000;
const STEP_MILLISECONDS = 20_000;
const POLL_MILLISECONDS = 200;
const PIPE_PROBE_MILLISECONDS = 1000;
const BYTE_ORDER_MARK = /^﻿/u;

const sandboxes: string[] = [];
const started: ReturnType<typeof spawn>[] = [];

function isPipeHeld() {
  return new Promise<boolean>(resolve => {
    const socket = net.connect(PICKER_PIPE_NAME);
    const timer = setTimeout(() => {
      socket.destroy();
      resolve(false);
    }, PIPE_PROBE_MILLISECONDS);
    socket.on("error", () => {
      clearTimeout(timer);
      resolve(false);
    });
    socket.on("connect", () => {
      clearTimeout(timer);
      socket.destroy();
      resolve(true);
    });
  });
}

function sandboxWith(
  profiles: readonly {
    directory: string;
    name: string;
  }[]
) {
  const root = mkdtempSync(path.join(tmpdir(), "cyber-picker-it-"));
  sandboxes.push(root);
  const localAppData = path.join(root, "local");
  const userData = path.join(localAppData, "Microsoft", "Edge", "User Data");
  const infoCache: Record<string, { name: string }> = {};
  for (const { directory, name } of profiles) {
    const folder = path.join(userData, directory, "EdgeJourneys");
    mkdirSync(folder, { recursive: true });
    const database = new DatabaseSync(path.join(folder, "EdgeJourneys.db"));
    database.exec("CREATE TABLE journeys (id INTEGER PRIMARY KEY, title TEXT)");
    database.close();
    infoCache[directory] = { name };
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
  const exited = new Promise<number | null>(resolve => child.once("exit", code => resolve(code)));
  return {
    child,
    exited
  };
}

function powershell({ script, args }: { script: string; args: string[] }) {
  return execFileSync("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script, ...args], {
    encoding: "utf8",
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"]
  }).trim();
}

function uia({ pid, action, id = "" }: { pid: number | undefined; action: string; id?: string }) {
  const output = powershell({
    script: UIA_SCRIPT,
    args: ["-ProcessId", String(pid), "-Action", action, "-Id", id]
  });
  return output.length === 0 ? null : JSON.parse(output.replace(BYTE_ORDER_MARK, ""));
}

function windowAction({ pid, action }: { pid: number | undefined; action: string }) {
  return powershell({
    script: WINDOW_SCRIPT,
    args: ["-ProcessId", String(pid), "-Action", action]
  });
}

async function until({
  describe: what,
  probe,
  timeoutMilliseconds = STEP_MILLISECONDS
}: {
  describe: string;
  probe(): boolean;
  timeoutMilliseconds?: number;
}) {
  const deadline = Date.now() + timeoutMilliseconds;
  while (Date.now() < deadline) {
    try {
      if (probe()) {
        return;
      }
    } catch {
      // the window is not there yet
    }

    await new Promise(resolve => setTimeout(resolve, POLL_MILLISECONDS));
  }

  throw new Error(`timed out waiting for ${what}`);
}

async function endsWithin({ exited, milliseconds }: { exited: Promise<number | null>; milliseconds: number }) {
  return await Promise.race([
    exited,
    new Promise<string>(resolve => setTimeout(() => resolve("still running"), milliseconds))
  ]);
}

describe("the picker as the built bundle", () => {
  before(async () => {
    const isHeld = await isPipeHeld();
    assert.equal(isHeld, false, "a picker is already open on this machine; close it and run again");
    execFileSync(process.execPath, [...NODE_FLAGS, path.join(PROJECT_ROOT, "scripts", "build-app.ts")], {
      cwd: PROJECT_ROOT,
      stdio: "ignore"
    });
  });

  after(() => {
    for (const child of started) {
      const isRunning = child.exitCode === null;
      if (isRunning) {
        child.kill();
      }
    }

    for (const root of sandboxes) {
      rmSync(root, {
        recursive: true,
        force: true
      });
    }
  });

  test("choosing writes the profile file, the first row removes it, a second launch focuses the first", async () => {
    const { localAppData, choiceFile } = sandboxWith([
      {
        directory: "Default",
        name: "Person 1"
      },
      {
        directory: "Profile 1",
        name: "Work"
      }
    ]);
    const first = startPicker(localAppData);
    const pid = first.child.pid;
    await until({
      describe: "the list",
      probe: () =>
        uia({
          pid,
          action: "exists",
          id: "profile-automatic"
        }) === true,
      timeoutMilliseconds: WAIT_MILLISECONDS
    });

    uia({
      pid,
      action: "invoke",
      id: "profile-Profile 1"
    });
    await until({
      describe: "the choice file",
      probe: () => existsSync(choiceFile)
    });
    assert.equal(readFileSync(choiceFile, "utf8").trim(), "Profile 1");

    uia({
      pid,
      action: "invoke",
      id: "profile-automatic"
    });
    await until({
      describe: "the choice file to go",
      probe: () => !existsSync(choiceFile)
    });

    windowAction({
      pid,
      action: "minimize"
    });
    assert.equal(
      windowAction({
        pid,
        action: "read"
      }),
      "Minimized"
    );
    const second = startPicker(localAppData);
    assert.equal(
      await endsWithin({
        exited: second.exited,
        milliseconds: STEP_MILLISECONDS
      }),
      0
    );
    assert.equal(
      windowAction({
        pid: second.child.pid,
        action: "count"
      }),
      "0"
    );
    await until({
      describe: "the first window to come forward",
      probe: () =>
        windowAction({
          pid,
          action: "read"
        }) !== "Minimized"
    });
    assert.equal(
      windowAction({
        pid,
        action: "count"
      }),
      "1"
    );
    assert.equal(first.child.exitCode, null);

    windowAction({
      pid,
      action: "close"
    });
    assert.equal(
      await endsWithin({
        exited: first.exited,
        milliseconds: STEP_MILLISECONDS
      }),
      0
    );
  });

  test("with one profile the process exits without a window", async () => {
    const { localAppData } = sandboxWith([
      {
        directory: "Default",
        name: "Person 1"
      }
    ]);
    const only = startPicker(localAppData);
    assert.equal(
      await endsWithin({
        exited: only.exited,
        milliseconds: WAIT_MILLISECONDS
      }),
      0
    );
  });
});
