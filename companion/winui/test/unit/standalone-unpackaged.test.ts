import assert from "node:assert/strict";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterEach, describe, test } from "node:test";

import { runStatus } from "#src/cli/status.ts";
import { launcherPath, resolveContext } from "#src/setup/context.ts";
import { perform, readInstall, remove, tryPerform } from "#src/setup/install.ts";
import { handOver, isInsidePackage } from "#src/setup/runtime.ts";
import { isStartManagedByWindows, setStartWithWindows } from "#src/setup/startup.ts";
import { startTray } from "#src/tray/tray.ts";
import type { TrayOptions } from "#src/tray/tray.ts";

import { createMemoryRegistry, createSandbox, TEST_IDENTITY } from "./setup-fixtures.ts";

const RUN_KEY = String.raw`Software\Microsoft\Windows\CurrentVersion\Run`;
const EDGE_KEY = String.raw`Software\Microsoft\Edge\NativeMessagingHosts\com.avi12.cyber_journeys`;
const STORE_API_PATTERN = /Windows\.Services\.Store|StoreContext|ms-windows-store|GetAppLicenseAsync/u;
const SOURCE_DIRECTORY = join(import.meta.dirname, "..", "..", "src");
const PACKAGED_LAUNCHER = String.raw`C:\Program Files\WindowsApps\x\cyber-journeys.exe`;

const sandboxes: ReturnType<typeof createSandbox>[] = [];

function launcherIn({ sandbox, folder }: { sandbox: ReturnType<typeof createSandbox>; folder: string }) {
  const launcher = join(sandbox.root, folder, "cyber-journeys.exe");
  mkdirSync(dirname(launcher), { recursive: true });
  writeFileSync(launcher, "");
  return launcher;
}

function unzippedFolder() {
  const sandbox = createSandbox();
  sandboxes.push(sandbox);
  const memory = createMemoryRegistry();
  const launcher = launcherIn({
    sandbox,
    folder: "unzipped"
  });
  const options = {
    env: sandbox.env,
    registry: memory.registry,
    identity: TEST_IDENTITY,
    executablePath: launcher
  };
  return {
    sandbox,
    memory,
    launcher,
    options
  };
}

afterEach(() => {
  for (const sandbox of sandboxes.splice(0)) {
    sandbox.cleanup();
  }
});

function sourceFiles(directory: string) {
  return readdirSync(directory, { recursive: true }).map(entry => join(directory, String(entry)));
}

function trayOptionsFor({
  options,
  events
}: {
  options: ReturnType<typeof unzippedFolder>["options"];
  events: string[];
}) {
  const trayOptions: TrayOptions = {
    presence: {
      hold: () => Promise.resolve(true),
      release: () => undefined
    },
    install: {
      read: () => readInstall(options),
      tryPerform() {
        const result = tryPerform(options);
        return {
          isConnected: result.ok,
          detail: result.detail
        };
      }
    },
    startup: {
      isEnabled: () => false,
      isManagedByWindows: () => false,
      set: isEnabled => isEnabled
    },
    profiles: {
      list: () => [],
      isChoosable: () => false,
      settle: () => "",
      write: () => undefined,
      clear: () => undefined,
      watch: () => ({ close: () => undefined })
    },
    log: {
      write: message => events.push(message),
      filePath: () => "log"
    },
    shell: {
      start: () => undefined,
      open: () => undefined,
      reveal: () => undefined
    },
    runtime: {
      canUpdateItself: false,
      requestUpdateCheck: () => Promise.resolve(),
      onUpdateAvailable: () => () => undefined,
      reload: () => undefined,
      prune: () => Promise.resolve(),
      installedVersion: () => Promise.resolve(""),
      takeOverFromPackage: () => events.push("takeover"),
      fileExists: () => true,
      directoryExists: () => true
    },
    identity: {
      displayName: "Cyber Journeys",
      version: TEST_IDENTITY.version,
      authorUrl: TEST_IDENTITY.authorUrl,
      executablePath: options.executablePath
    },
    iconPath: "icon.ico",
    quit: () => undefined,
    createTray: () => ({
      notify: () => undefined,
      remove: () => undefined
    }),
    scheduler: {
      repeat() {
        events.push("schedule");
        return { stop: () => undefined };
      }
    }
  };
  return trayOptions;
}

describe("the standalone folder, unpackaged", () => {
  test("SA-1 a folder outside WindowsApps and the hand-over copy is not packaged and Windows owns no switch", () => {
    const { options } = unzippedFolder();
    const context = resolveContext(options);
    assert.equal(context.isPackaged, false);
    assert.equal(context.isInsidePackage, false);
    assert.equal(isInsidePackage(options), false);
    assert.equal(isStartManagedByWindows(options), false);
    assert.equal(readInstall(options).isPackaged, false);
  });

  test("SA-2 the executable is the launcher the app is told about, never node.exe", () => {
    const launcher = String.raw`D:\share\cj\cyber-journeys.exe`;
    assert.equal(launcherPath({ CYBER_JOURNEYS_LAUNCHER: launcher }), launcher);
  });

  test("SA-3 the Run value is the quoted launcher and the word tray", () => {
    const { memory, launcher, options } = unzippedFolder();
    setStartWithWindows({
      isEnabled: true,
      options
    });
    assert.equal(memory.registry.readValue(RUN_KEY, "Cyber Journeys"), `"${launcher}" tray`);
  });

  test("SA-4 the host manifest path is the launcher in the unzipped folder", () => {
    const { launcher, options } = unzippedFolder();
    const state = perform(options);
    assert.equal(state.hostEntry, launcher);
    assert.equal(JSON.parse(readFileSync(state.manifestPath, "utf8")).path, launcher);
    assert.equal(state.isInstalled, true);
  });

  test("SA-5 there is no hand-over copy: only the host folder is written", () => {
    const { sandbox, options } = unzippedFolder();
    perform(options);
    assert.deepEqual(readdirSync(join(sandbox.localAppData, "Cyber Journeys")), ["host"]);
  });

  test("SA-6 a tray start outside a package never hands over", async () => {
    const { options } = unzippedFolder();
    assert.equal(isInsidePackage(options), false);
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
    const { memory, sandbox, options } = unzippedFolder();
    const log = join(sandbox.localAppData, "Cyber Journeys", "companion.log");
    sandbox.writeFile({
      path: log,
      content: "keep"
    });
    perform(options);
    setStartWithWindows({
      isEnabled: true,
      options
    });
    remove(options);
    assert.equal(memory.defaults.has(EDGE_KEY), false);
    assert.equal(memory.registry.readValue(RUN_KEY, "Cyber Journeys"), undefined);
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

  test("SA-9 status says packaged: no", async () => {
    const { options } = unzippedFolder();
    const lines: string[] = [];
    await runStatus({
      output: {
        line: text => lines.push(text)
      },
      identity: {
        appName: "cyber-journeys",
        version: TEST_IDENTITY.version,
        isStoreBuild: false
      },
      status: {
        readInstall: () => perform(options),
        isRunning: () => Promise.resolve(false),
        askVersion: () => Promise.resolve({ error: "none" })
      }
    });
    assert.ok(lines.includes("  packaged    : no"));
    assert.ok(lines.includes("  licence     : not checked - free build"));
  });

  test("SA-10 a moved folder leaves a stale manifest and install rewrites it", () => {
    const { sandbox, launcher, options } = unzippedFolder();
    perform(options);
    rmSync(dirname(launcher), {
      recursive: true,
      force: true
    });
    const moved = launcherIn({
      sandbox,
      folder: "moved"
    });
    const movedOptions = {
      ...options,
      executablePath: moved
    };
    assert.equal(readInstall(movedOptions).isInstalled, false);
    const rewritten = perform(movedOptions);
    assert.equal(rewritten.hostEntry, moved);
    assert.equal(rewritten.isInstalled, true);
  });

  test("SA-11 the tray re-registers a stale manifest on start and schedules no update check", async () => {
    const { sandbox, launcher, options } = unzippedFolder();
    perform(options);
    rmSync(dirname(launcher), {
      recursive: true,
      force: true
    });
    const movedOptions = {
      ...options,
      executablePath: launcherIn({
        sandbox,
        folder: "moved"
      })
    };
    assert.equal(readInstall(movedOptions).isInstalled, false);
    const events: string[] = [];
    await startTray(
      trayOptionsFor({
        options: movedOptions,
        events
      })
    );
    assert.equal(readInstall(movedOptions).isInstalled, true);
    assert.equal(readInstall(movedOptions).hostEntry, movedOptions.executablePath);
    assert.ok(!events.includes("schedule"));
    assert.ok(!events.includes("takeover"));
  });

  test("SA-12 no source file calls a Store API", () => {
    const offenders = sourceFiles(SOURCE_DIRECTORY).filter(
      file => file.endsWith(".ts") && STORE_API_PATTERN.test(readFileSync(file, "utf8"))
    );
    assert.deepEqual(offenders, []);
  });
});
