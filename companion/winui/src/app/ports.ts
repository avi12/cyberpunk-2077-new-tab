import { existsSync, statSync } from "node:fs";

import { Runtime } from "winui-svelte/chrome/runtime";
import { Updater } from "winui-svelte/updater";

import { profilesWithJourneys } from "../core/edge-profiles.ts";
import { isChoosable } from "../core/edge-profiles.ts";
import { IDENTITY } from "../core/identity.ts";
import { logFilePath, writeLog } from "../core/log.ts";
import { clearProfileChoice, settleProfileChoice, writeProfileChoice } from "../core/profile-choice.ts";
import { watchProfiles } from "../core/profile-watch.ts";
import { readInstall, tryPerform } from "../setup/install.ts";
import { installedVersion, takeOverFromPackage } from "../setup/runtime.ts";
import { selfUpdateSource } from "../setup/self-update.ts";
import { isStartManagedByWindows, isStartWithWindowsEnabled, setStartWithWindows } from "../setup/startup.ts";
import type { LogPort, ProfilesPort, RuntimePort } from "../tray/ports.ts";
import type { InstallPort, StartupPort } from "../tray/ports.ts";
import type { PickerPorts } from "../ui/picker-ports.ts";
import { createShell } from "./shell.ts";

export function createLogPort() {
  const port: LogPort = {
    write: message => writeLog(message),
    filePath: () => logFilePath()
  };
  return port;
}

export function createProfilesPort() {
  const port: ProfilesPort = {
    list: () => profilesWithJourneys(),
    isChoosable,
    settle: profiles => settleProfileChoice(profiles),
    write: directory => writeProfileChoice(directory),
    clear: () => clearProfileChoice(),
    watch: onChanged => watchProfiles(onChanged)
  };
  return port;
}

export function createInstallPort() {
  const port: InstallPort = {
    read: () => readInstall(),
    tryPerform() {
      const result = tryPerform();
      return {
        isConnected: result.ok,
        detail: result.detail
      };
    }
  };
  return port;
}

export function createStartupPort() {
  const port: StartupPort = {
    isEnabled: () => isStartWithWindowsEnabled(),
    isManagedByWindows: () => isStartManagedByWindows(),
    set: isEnabled => setStartWithWindows(isEnabled)
  };
  return port;
}

function directoryExists(path: string) {
  return statSync(path, { throwIfNoEntry: false })?.isDirectory() === true;
}

function createUpdates() {
  const source = selfUpdateSource({ identity: IDENTITY });
  const isUnavailable = source === undefined;
  if (isUnavailable) {
    return undefined;
  }

  const runtime = new Runtime({
    packageInfo: () => null,
    packageJson: () => ({
      file: "package.json",
      text: JSON.stringify({
        name: IDENTITY.appName,
        version: IDENTITY.version
      })
    }),
    suspendSource: null,
    updates: source,
    exitApp: () => undefined
  });
  const updater = new Updater({
    ...source,
    currentVersion: IDENTITY.version
  });
  return {
    runtime,
    updater
  };
}

export function createRuntimePort() {
  const updates = createUpdates();
  const port: RuntimePort = {
    canUpdateItself: updates !== undefined,
    requestUpdateCheck: () => updates?.runtime.requestUpdateCheck() ?? Promise.resolve(),
    onUpdateAvailable(listener) {
      updates?.runtime.onUpdateAvailable.addListener(listener);
      return () => updates?.runtime.onUpdateAvailable.removeListener(listener);
    },
    reload: () => updates?.runtime.reload(),
    prune: () => updates?.updater.prune() ?? Promise.resolve(),
    installedVersion: () => installedVersion(),
    takeOverFromPackage: () => takeOverFromPackage(),
    fileExists: path => existsSync(path),
    directoryExists
  };
  return port;
}

export function createRealShell() {
  return createShell({ log: message => writeLog(message) });
}

/** What the picker window runs against; `focusRequests` is how a second launch brings it forward */
export function createPickerPorts({ focusRequests }: { focusRequests?: PickerPorts["focusRequests"] } = {}) {
  const ports: PickerPorts = {
    profiles: createProfilesPort(),
    log: createLogPort(),
    shell: createRealShell(),
    identity: {
      displayName: IDENTITY.displayName,
      version: IDENTITY.version,
      authorUrl: IDENTITY.authorUrl
    },
    ...(focusRequests === undefined ? {} : { focusRequests })
  };
  return ports;
}
