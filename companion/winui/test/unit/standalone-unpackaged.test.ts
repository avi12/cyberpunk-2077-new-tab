import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";

import { resolveContext } from "#src/setup/context.ts";
import { perform, readInstall, remove, tryPerform } from "#src/setup/install.ts";
import { handOver, isHandingOver } from "#src/setup/runtime.ts";
import { isStartManagedByWindows, setStartWithWindows } from "#src/setup/startup.ts";
import { startTray } from "#src/tray/tray.ts";

import { createSandbox, EDGE_KEY, RUN_KEY, TEST_IDENTITY } from "./setup-fixtures.ts";
import { setUpTray } from "./tray-fixtures.ts";

const STORE_API_PATTERN = /Windows\.Services\.Store|StoreContext|ms-windows-store|GetAppLicenseAsync/u;
const SOURCE_DIRECTORY = join(import.meta.dirname, "..", "..", "src");
const PACKAGED_LAUNCHER = String.raw`C:\Program Files\WindowsApps\x\cyber-journeys.exe`;

function unzippedFolder() {
  const sandbox = createSandbox();
  const launcher = join(sandbox.root, "unzipped", "cyber-journeys.exe");
  sandbox.writeFile(launcher);
  return {
    ...sandbox,
    launcher,
    options: {
      ...sandbox.setupOptions,
      executablePath: launcher
    }
  };
}

/** Edge pointed at an unzipped folder, which then moved: the options of the app in its new place */
function movedFolder() {
  const { launcher, options, root, writeFile } = unzippedFolder();
  perform(options);
  rmSync(launcher);
  const executablePath = join(root, "moved", "cyber-journeys.exe");
  writeFile(executablePath);
  return {
    ...options,
    executablePath
  };
}

describe("the standalone folder, unpackaged", () => {
  test("SA-1 a folder outside WindowsApps and the hand-over copy is not packaged and Windows owns no switch", () => {
    const { options } = unzippedFolder();
    const context = resolveContext(options);
    assert.equal(context.isPackaged, false);
    assert.equal(context.isInsidePackage, false);
    assert.equal(isHandingOver(options), false);
    assert.equal(isStartManagedByWindows(options), false);
    assert.equal(readInstall(options).isPackaged, false);
  });

  test("SA-4 the host manifest path is the launcher in the unzipped folder", () => {
    const { launcher, options } = unzippedFolder();
    const state = perform(options);
    assert.equal(state.hostEntry, launcher);
    assert.equal(JSON.parse(readFileSync(state.manifestPath, "utf8")).path, launcher);
    assert.equal(state.isInstalled, true);
  });

  test("SA-5 there is no hand-over copy: only the host folder is written", () => {
    const { installRoot, options } = unzippedFolder();
    perform(options);
    assert.deepEqual(readdirSync(installRoot), ["host"]);
  });

  test("SA-6 a tray start outside a package never hands over", async () => {
    const { options } = unzippedFolder();
    const result = await handOver({
      ...options,
      presence: {
        ask: () => Promise.resolve(TEST_IDENTITY.version),
        requestStop: () => Promise.resolve(true),
        waitUntilRunning: () => Promise.resolve(false)
      }
    });
    assert.equal(result, 0);
  });

  test("SA-7 uninstall removes the key, the manifest and the Run value, and leaves the log", () => {
    const { memory, installRoot, options, writeFile } = unzippedFolder();
    const log = join(installRoot, "companion.log");
    writeFile(log, "keep");
    const { manifestPath } = perform(options);
    setStartWithWindows({
      isEnabled: true,
      options
    });
    remove(options);
    assert.equal(memory.defaults.has(EDGE_KEY), false);
    assert.equal(memory.registry.readValue(RUN_KEY, "Cyber Journeys"), undefined);
    assert.equal(existsSync(manifestPath), false);
    assert.equal(readInstall(options).hostEntry, "");
    assert.equal(readFileSync(log, "utf8"), "keep");
    assert.doesNotThrow(() => {
      remove(options);
    });
  });

  test("SA-8 a packaged uninstall leaves the Run value to Windows", () => {
    const { memory, options } = unzippedFolder();
    memory.registry.setValue(RUN_KEY, "Cyber Journeys", "kept");
    remove({
      ...options,
      executablePath: PACKAGED_LAUNCHER
    });
    assert.equal(memory.registry.readValue(RUN_KEY, "Cyber Journeys"), "kept");
  });

  test("SA-10 a moved folder leaves a stale manifest and install rewrites it", () => {
    const options = movedFolder();
    assert.equal(readInstall(options).isInstalled, false);
    const rewritten = perform(options);
    assert.equal(rewritten.hostEntry, options.executablePath);
    assert.equal(rewritten.isInstalled, true);
  });

  test("SA-11 the tray re-registers a stale manifest on start and schedules no update check", async () => {
    const options = movedFolder();
    assert.equal(readInstall(options).isInstalled, false);
    const tray = setUpTray();
    await startTray({
      ...tray.options,
      install: {
        read: () => readInstall(options),
        tryPerform() {
          const { ok, detail } = tryPerform(options);
          return {
            isConnected: ok,
            detail
          };
        }
      }
    });
    assert.equal(readInstall(options).isInstalled, true);
    assert.equal(readInstall(options).hostEntry, options.executablePath);
    assert.ok(!tray.events.some(event => event.startsWith("schedule")));
    assert.ok(!tray.events.includes("takeover"));
  });

  test("SA-12 no source file calls a Store API", () => {
    const offenders = readdirSync(SOURCE_DIRECTORY, {
      recursive: true,
      encoding: "utf8"
    }).filter(
      file => file.endsWith(".ts") && STORE_API_PATTERN.test(readFileSync(join(SOURCE_DIRECTORY, file), "utf8"))
    );
    assert.deepEqual(offenders, []);
  });
});
