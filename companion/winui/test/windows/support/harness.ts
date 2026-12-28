import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import { buildApp } from "winui-svelte/vite";

import { uia } from "./uia.ts";

const PROJECT_ROOT = path.join(import.meta.dirname, "..", "..", "..");
const BUILD_DIRECTORY = path.join(PROJECT_ROOT, ".verify", "picker-test");
const ICON_PATH = path.join(PROJECT_ROOT, "assets", "companion.ico");
export const START_MILLISECONDS = 120_000;
const EXIT_MILLISECONDS = 15_000;

const DEFAULT_PROFILE = {
  directory: "Default",
  name: "Person 1"
};
export const ONE_PROFILE = [DEFAULT_PROFILE];
export const TWO_PROFILES = [
  DEFAULT_PROFILE,
  {
    directory: "Profile 1",
    name: "Work"
  }
];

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

/** The picker over two fake profiles, the first of them chosen */
export async function startPicker() {
  await buildFixture();
  const directory = mkdtempSync(path.join(tmpdir(), "cyber-picker-"));
  const stateFile = path.join(directory, "state.json");
  const writesFile = path.join(directory, "writes.log");
  writeFileSync(writesFile, "");

  function setState(state: { profiles: typeof TWO_PROFILES; chosen: string }) {
    writeFileSync(stateFile, JSON.stringify(state));
    const later = new Date(Date.now() + Math.random() * 1000 + 1000);
    utimesSync(stateFile, later, later);
  }

  setState({
    profiles: TWO_PROFILES,
    chosen: "Default"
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
  const exited = once(child, "exit");

  function writes() {
    return readFileSync(writesFile, "utf8")
      .split("\n")
      .filter(line => line.length > 0);
  }

  async function stop() {
    child.kill();
    await Promise.race([exited, sleep(EXIT_MILLISECONDS)]);
    rmSync(directory, {
      recursive: true,
      force: true
    });
  }

  return {
    uia: (action: Omit<Parameters<typeof uia>[0], "pid">) =>
      uia({
        ...action,
        pid: child.pid
      }),
    writes,
    audit: () => JSON.parse(readFileSync(path.join(directory, "audit.json"), "utf8")),
    setState,
    stop
  };
}
