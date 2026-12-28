import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { createShell } from "#src/app/shell.ts";
import type { SpawnProcess } from "#src/app/shell.ts";
import { profilesWithJourneys } from "#src/core/edge-profiles.ts";
import { isChoosable } from "#src/core/edge-profiles.ts";
import { IDENTITY } from "#src/core/identity.ts";
import { logFilePath, writeLog } from "#src/core/log.ts";
import { clearProfileChoice, settleProfileChoice, writeProfileChoice } from "#src/core/profile-choice.ts";
import { watchProfiles } from "#src/core/profile-watch.ts";
import { readInstall, tryPerform } from "#src/setup/install.ts";
import { createRegistry } from "#src/setup/registry.ts";
import type { Registry } from "#src/setup/registry.ts";
import { installedVersion, takeOverFromPackage } from "#src/setup/runtime.ts";
import { isStartManagedByWindows, isStartWithWindowsEnabled, setStartWithWindows } from "#src/setup/startup.ts";
import type { InstallPort, LogPort, ProfilesPort, RuntimePort, StartupPort } from "#src/tray/ports.ts";

const REG_TIMEOUT_MILLISECONDS = 10_000;
const KEY_PREFIX_ROOT = "Software\\CyberJourneysIntegrationTest-";
const RANDOM_BYTES = 6;
const REAL_EDGE_KEY_FRAGMENT = "microsoft\\edge\\nativemessaginghosts";
const REAL_RUN_KEY_FRAGMENT = "microsoft\\windows\\currentversion\\run";
const EXPLORER = "explorer.exe";

function runRegistryGuarded({ args, keyPrefix }: { args: string[]; keyPrefix: string }) {
  const target = args[1] ?? "";
  const isSandboxKey = target.startsWith(`HKCU\\${keyPrefix}`);
  if (!isSandboxKey) {
    throw new Error(`integration test refused a registry key outside its sandbox: ${target}`);
  }

  return execFileSync("reg.exe", args, {
    encoding: "utf8",
    timeout: REG_TIMEOUT_MILLISECONDS,
    windowsHide: true,
    stdio: ["ignore", "pipe", "ignore"]
  });
}

function createSandboxRegistry(keyPrefix: string) {
  const inner = createRegistry({
    run: args =>
      runRegistryGuarded({
        args,
        keyPrefix
      })
  });

  function prefixed(key: string) {
    const lower = key.toLowerCase();
    const isRealKeyShape = lower.includes(REAL_EDGE_KEY_FRAGMENT) || lower.includes(REAL_RUN_KEY_FRAGMENT);
    const isAlreadyPrefixed = key.startsWith(keyPrefix);
    const isUnexpected = isAlreadyPrefixed || !isRealKeyShape;
    if (isUnexpected) {
      throw new Error(`unexpected registry key ${key}`);
    }

    return `${keyPrefix}${key}`;
  }

  const registry: Registry = {
    readDefault: key => inner.readDefault(prefixed(key)),
    setDefault: (key, value) => inner.setDefault(prefixed(key), value),
    deleteKey: key => inner.deleteKey(prefixed(key)),
    readValue: (key, name) => inner.readValue(prefixed(key), name),
    setValue: (key, name, value) => inner.setValue(prefixed(key), name, value),
    deleteValue: (key, name) => inner.deleteValue(prefixed(key), name)
  };
  return registry;
}

function regQuery(keyPath: string) {
  try {
    return execFileSync("reg.exe", ["query", keyPath, "/s"], {
      encoding: "utf8",
      windowsHide: true,
      stdio: ["ignore", "pipe", "ignore"]
    });
  } catch {
    return undefined;
  }
}

export function queryRegistry({ keyPrefix, key }: { keyPrefix: string; key: string }) {
  return regQuery(`HKCU\\${keyPrefix}${key}`);
}

export function isSandboxKeyGone(keyPrefix: string) {
  return regQuery(`HKCU\\${keyPrefix}`.replace(/\\$/u, "")) === undefined;
}

export const EDGE_KEY = "Software\\Microsoft\\Edge\\NativeMessagingHosts\\com.avi12.cyber_journeys";
export const RUN_KEY = "Software\\Microsoft\\Windows\\CurrentVersion\\Run";

export function localState(infoCache: Record<string, { name: string }>) {
  return JSON.stringify({ profile: Object.fromEntries([["info_cache", infoCache]]) });
}

interface RecordedSpawn {
  file: string;
  args: string[];
  detached: boolean | undefined;
  stdio: unknown;
}

export interface ExistingSandbox {
  root: string;
  keyPrefix: string;
  pipeName: string;
}

export function createSandbox({
  isPackaged = false,
  existing
}: {
  isPackaged?: boolean;
  existing?: ExistingSandbox;
} = {}) {
  const root = existing?.root ?? mkdtempSync(path.join(tmpdir(), "cyber-it-"));
  const keyPrefix = existing?.keyPrefix ?? `${KEY_PREFIX_ROOT}${randomBytes(RANDOM_BYTES).toString("hex")}\\`;
  const localAppData = path.join(root, "local");
  const appData = path.join(localAppData, IDENTITY.appDataFolder);
  const userData = path.join(localAppData, "Microsoft", "Edge", "User Data");
  mkdirSync(userData, { recursive: true });
  const binDirectory = isPackaged ? path.join(appData, "app", IDENTITY.version) : path.join(root, "bin");
  mkdirSync(binDirectory, { recursive: true });
  const executablePath = path.join(binDirectory, "cyber-journeys.exe");
  writeFileSync(executablePath, "");
  const pipeName = existing?.pipeName ?? `\\\\.\\pipe\\cyber-it-${randomBytes(RANDOM_BYTES).toString("hex")}`;
  const env = { LOCALAPPDATA: localAppData };
  const registry = createSandboxRegistry(keyPrefix);
  const setupOptions = {
    env,
    registry,
    executablePath
  };
  const spawns: RecordedSpawn[] = [];
  const children: number[] = [];

  const profileNames: Record<string, { name: string }> = {};

  function addProfile({ directory, name }: { directory: string; name: string }) {
    const database = path.join(userData, directory, "EdgeJourneys", "EdgeJourneys.db");
    mkdirSync(path.dirname(database), { recursive: true });
    writeFileSync(database, "");
    const statePath = path.join(userData, "Local State");
    profileNames[directory] = { name };
    writeFileSync(statePath, localState(profileNames));
  }

  function spawnProcess({ file, args, spawnOptions }: Parameters<SpawnProcess>[0]) {
    spawns.push({
      file,
      args,
      detached: spawnOptions.detached,
      stdio: spawnOptions.stdio
    });

    const isExplorer = file === EXPLORER;
    if (isExplorer) {
      return {
        once: () => undefined,
        unref: () => undefined
      };
    }

    const child = spawn(file, args, spawnOptions);
    const hasPid = child.pid !== undefined;
    if (hasPid) {
      children.push(child.pid);
    }

    return child;
  }

  const logPort: LogPort = {
    write: message =>
      writeLog({
        message,
        directory: appData
      }),
    filePath: () => logFilePath(appData)
  };

  const installPort: InstallPort = {
    read: () => readInstall(setupOptions),
    tryPerform() {
      const result = tryPerform(setupOptions);
      return {
        isConnected: result.ok,
        detail: result.detail
      };
    }
  };

  const startupPort: StartupPort = {
    isEnabled: () => isStartWithWindowsEnabled(setupOptions),
    isManagedByWindows: () => isStartManagedByWindows(setupOptions),
    set: isEnabled =>
      setStartWithWindows({
        isEnabled,
        options: setupOptions
      })
  };

  const profilesPort: ProfilesPort = {
    list: () =>
      profilesWithJourneys({
        userData,
        appDataDirectory: appData
      }),
    isChoosable,
    settle: profiles =>
      settleProfileChoice({
        profiles,
        directory: appData
      }),
    write: directory =>
      writeProfileChoice({
        profile: directory,
        directory: appData
      }),
    clear: () => clearProfileChoice(appData),
    watch: onChanged =>
      watchProfiles({
        onChanged,
        userData,
        appDataDirectory: appData
      })
  };

  function directoryExists(directory: string) {
    return statSync(directory, { throwIfNoEntry: false })?.isDirectory() === true;
  }

  const runtimePort: RuntimePort = {
    canUpdateItself: false,
    requestUpdateCheck: () => Promise.resolve(),
    onUpdateAvailable: () => () => undefined,
    reload: () => undefined,
    prune: () => Promise.resolve(),
    installedVersion: () => installedVersion(setupOptions),
    takeOverFromPackage: () => takeOverFromPackage(setupOptions),
    fileExists: file => existsSync(file),
    directoryExists
  };

  function trayOptions({
    pickerEntry,
    launcher = executablePath
  }: {
    pickerEntry?: string;
    launcher?: string;
  } = {}) {
    return {
      install: installPort,
      startup: startupPort,
      profiles: profilesPort,
      log: logPort,
      shell: createShell({
        log: message => logPort.write(message),
        spawnProcess,
        entry: pickerEntry === undefined ? [] : [pickerEntry]
      }),
      runtime: runtimePort,
      identity: {
        displayName: IDENTITY.displayName,
        version: IDENTITY.version,
        authorUrl: IDENTITY.authorUrl,
        executablePath: launcher
      },
      iconPath: path.join(import.meta.dirname, "..", "..", "assets", "companion.ico")
    };
  }

  function cleanUp() {
    for (const pid of children) {
      try {
        process.kill(pid);
      } catch {
        // already gone
      }
    }

    const keyRoot = keyPrefix.replace(/\\$/u, "");
    try {
      execFileSync("reg.exe", ["delete", `HKCU\\${keyRoot}`, "/f"], {
        stdio: "ignore",
        windowsHide: true
      });
    } catch {
      // never created
    }

    rmSync(root, {
      recursive: true,
      force: true
    });
  }

  return {
    root,
    keyPrefix,
    localAppData,
    appData,
    userData,
    executablePath,
    pipeName,
    env,
    registry,
    spawns,
    addProfile,
    trayOptions,
    installPort,
    cleanUp
  };
}
