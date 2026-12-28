import { existsSync } from "node:fs";

import { Runtime } from "winui-svelte/chrome/runtime";
import { Updater } from "winui-svelte/updater";

import { isDirectory } from "#src/core/edge-paths.ts";
import { isChoosable } from "#src/core/edge-profile.ts";
import { profilesWithJourneys } from "#src/core/edge-profiles.ts";
import { IDENTITY } from "#src/core/identity.ts";
import { logFilePath, writeLog } from "#src/core/log.ts";
import { clearProfileChoice, settleProfileChoice, writeProfileChoice } from "#src/core/profile-choice.ts";
import { watchProfiles } from "#src/core/profile-watch.ts";
import { VARIANT } from "#src/core/variants.ts";
import { readInstall, tryPerform } from "#src/setup/install.ts";
import { installedVersion, takeOverFromPackage } from "#src/setup/runtime.ts";
import { selfUpdateSource } from "#src/setup/self-update.ts";
import { isStartManagedByWindows, isStartWithWindowsEnabled, setStartWithWindows } from "#src/setup/startup.ts";
import type { InstallPort, LogPort, ProfilesPort, RuntimePort, StartupPort } from "#src/tray/ports.ts";
import type { PickerPorts } from "#src/ui/picker-ports.ts";

import { createShell } from "./shell.ts";

export function createLogPort() {
  return {
    write: message => writeLog({ message }),
    filePath: logFilePath
  } satisfies LogPort;
}

export function createProfilesPort() {
  return {
    list: profilesWithJourneys,
    isChoosable,
    settle: profiles => settleProfileChoice({ profiles }),
    write: directory => writeProfileChoice({ profile: directory }),
    clear: clearProfileChoice,
    watch: onChanged => watchProfiles({ onChanged })
  } satisfies ProfilesPort;
}

export function createInstallPort() {
  return {
    read: readInstall,
    tryPerform() {
      const result = tryPerform();
      return {
        isConnected: result.ok,
        detail: result.detail
      };
    }
  } satisfies InstallPort;
}

export function createStartupPort() {
  return {
    isEnabled: isStartWithWindowsEnabled,
    isManagedByWindows: isStartManagedByWindows,
    set: isEnabled => setStartWithWindows({ isEnabled })
  } satisfies StartupPort;
}

function createUpdates() {
  const source = selfUpdateSource({ identity: IDENTITY });
  if (!source) {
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
  return {
    canUpdateItself: updates !== undefined,
    requestUpdateCheck: () => updates?.runtime.requestUpdateCheck() ?? Promise.resolve(),
    onUpdateAvailable(listener) {
      updates?.runtime.onUpdateAvailable.addListener(listener);
      return () => updates?.runtime.onUpdateAvailable.removeListener(listener);
    },
    reload: () => updates?.runtime.reload(),
    prune: () => updates?.updater.prune() ?? Promise.resolve(),
    installedVersion,
    takeOverFromPackage,
    isUpdatedBySteam: IDENTITY.variant === VARIANT.STEAM,
    fileExists: existsSync,
    directoryExists: isDirectory
  } satisfies RuntimePort;
}

export function createRealShell() {
  return createShell({ log: message => writeLog({ message }) });
}

/** What the picker window runs against; `focusRequests` is how a second launch brings it forward */
export function createPickerPorts(focusRequests: NonNullable<PickerPorts["focusRequests"]>) {
  return {
    profiles: createProfilesPort(),
    log: createLogPort(),
    shell: createRealShell(),
    identity: IDENTITY,
    focusRequests
  } satisfies PickerPorts;
}
