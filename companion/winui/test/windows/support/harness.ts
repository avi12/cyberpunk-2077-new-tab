import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { buildApp } from "winui-svelte/vite";

const PROJECT_ROOT = path.join(import.meta.dirname, "..", "..", "..");
const BUILD_DIRECTORY = path.join(PROJECT_ROOT, ".verify", "picker-test");
const UIA_SCRIPT = path.join(import.meta.dirname, "uia.ps1");
const ICON_PATH = path.join(PROJECT_ROOT, "assets", "companion.ico");
const STEP_MILLISECONDS = 20_000;
const START_MILLISECONDS = 120_000;
const POLL_MILLISECONDS = 200;
const EXIT_MILLISECONDS = 15_000;
const BYTE_ORDER_MARK = /^﻿/u;

export interface FakeProfile {
  directory: string;
  name: string;
}

async function buildFixture() {
  await buildApp({
    root: PROJECT_ROOT,
    entries: {
      main: path.join(import.meta.dirname, "fixture-main.ts"),
      window: path.join(import.meta.dirname, "fixture-window.ts")
    },
    outDirectory: BUILD_DIRECTORY
  });
}

export async function startPicker({ profiles, chosen = "" }: { profiles: FakeProfile[]; chosen?: string }) {
  await buildFixture();
  const directory = mkdtempSync(path.join(tmpdir(), "cyber-picker-"));
  const stateFile = path.join(directory, "state.json");
  const writesFile = path.join(directory, "writes.log");
  writeFileSync(writesFile, "");

  function setState(state: { profiles: FakeProfile[]; chosen: string }) {
    writeFileSync(stateFile, JSON.stringify(state));
    const later = new Date(Date.now() + Math.random() * 1000 + 1000);
    utimesSync(stateFile, later, later);
  }

  setState({
    profiles,
    chosen
  });
  const child = spawn(
    process.execPath,
    ["--disable-warning=ExperimentalWarning", path.join(BUILD_DIRECTORY, "main.js")],
    {
      env: {
        ...process.env,
        PICKER_FIXTURE_DIR: directory,
        PICKER_ICON: ICON_PATH,
        WINUI_SVELTE_BACKGROUND: "1"
      },
      stdio: ["ignore", "ignore", "inherit"],
      windowsHide: true
    }
  );
  const exited = new Promise<number | null>(resolve => child.on("exit", code => resolve(code)));

  async function until<Value>({
    describe,
    probe,
    timeoutMilliseconds = STEP_MILLISECONDS
  }: {
    describe: string;
    probe(): Value | undefined | false;
    timeoutMilliseconds?: number;
  }) {
    const deadline = Date.now() + timeoutMilliseconds;
    while (Date.now() < deadline) {
      const found = probe();
      const isFound = found !== undefined && found !== false;
      if (isFound) {
        return found;
      }

      await new Promise(resolve => setTimeout(resolve, POLL_MILLISECONDS));
    }

    throw new Error(`timed out waiting for ${describe}`);
  }

  function uia({ action, id = "", name = "" }: { action: string; id?: string; name?: string }) {
    const output = execFileSync(
      "powershell.exe",
      [
        "-NoProfile",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        UIA_SCRIPT,
        "-ProcessId",
        String(child.pid),
        "-Action",
        action,
        "-Id",
        id,
        "-Name",
        name
      ],
      {
        encoding: "utf8",
        windowsHide: true
      }
    );
    return output.trim().length === 0 ? null : JSON.parse(output.replace(BYTE_ORDER_MARK, ""));
  }

  function tryUia(options: Parameters<typeof uia>[0]) {
    try {
      return uia(options);
    } catch {
      return null;
    }
  }

  function audit() {
    try {
      return JSON.parse(readFileSync(path.join(directory, "audit.json"), "utf8"));
    } catch {
      return undefined;
    }
  }

  function writes() {
    return readFileSync(writesFile, "utf8")
      .split("\n")
      .filter(line => line.length > 0);
  }

  async function stop() {
    child.kill();
    await Promise.race([exited, new Promise(resolve => setTimeout(resolve, EXIT_MILLISECONDS))]);
    rmSync(directory, {
      recursive: true,
      force: true
    });
  }

  return {
    child,
    until,
    uia,
    tryUia,
    writes,
    audit,
    setState,
    stop,
    startMilliseconds: START_MILLISECONDS
  };
}
