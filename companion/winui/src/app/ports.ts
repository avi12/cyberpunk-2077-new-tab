import { profilesWithJourneys } from "../core/edge-profiles.ts";
import { isChoosable } from "../core/edge-profiles.ts";
import { IDENTITY } from "../core/identity.ts";
import { logFilePath, writeLog } from "../core/log.ts";
import { clearProfileChoice, settleProfileChoice, writeProfileChoice } from "../core/profile-choice.ts";
import { watchProfiles } from "../core/profile-watch.ts";
import { readInstall, tryPerform } from "../setup/install.ts";
import { installedVersion, takeOverFromPackage } from "../setup/runtime.ts";
import { isStartManagedByWindows, isStartWithWindowsEnabled, setStartWithWindows } from "../setup/startup.ts";
import type { LogPort, ProfilesPort, RuntimePort } from "../tray/ports.ts";
import type { InstallPort, StartupPort } from "../tray/ports.ts";
import type { PickerPorts } from "../ui/picker-ports.ts";
import { createShell } from "./shell.ts";
import { existsSync, statSync } from "node:fs";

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

export function createRuntimePort() {
  const port: RuntimePort = {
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
    ...focusRequests === undefined ? {} : { focusRequests }
  };
  return ports;
}
