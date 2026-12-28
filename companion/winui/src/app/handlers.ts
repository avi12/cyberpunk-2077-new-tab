import { launchState } from "winui-svelte/updater";
import type { LifecycleHandlers } from "winui-svelte/updater";

import { COMMAND } from "#src/cli/command.ts";
import type { Command } from "#src/cli/command.ts";
import type { CommandHandler } from "#src/cli/dispatch.ts";
import type { CliOutput } from "#src/cli/environment.ts";
import { runInstall, runUninstall } from "#src/cli/install.ts";
import { runInConsole, runStart, runStop } from "#src/cli/lifecycle.ts";
import { printJourneys, printTips } from "#src/cli/read.ts";
import { runStatus } from "#src/cli/status.ts";
import { runHost } from "#src/core/host.ts";
import { IDENTITY } from "#src/core/identity.ts";
import { readJourneys } from "#src/core/journeys.ts";
import { writeLog } from "#src/core/log.ts";
import { createPresence } from "#src/core/presence.ts";
import { readTips } from "#src/core/tips.ts";
import { VARIANT } from "#src/core/variants.ts";
import { launcherPath } from "#src/setup/context.ts";
import { perform, readInstall, remove } from "#src/setup/install.ts";
import { registerProgram, unregisterProgram } from "#src/setup/program-entry.ts";
import { askRegisteredHostVersion } from "#src/setup/registered-host.ts";
import { handOver, isHandingOver, registerSteamCopy, removeSteamCopies, stopRunning } from "#src/setup/runtime.ts";
import { launchPickerWindow } from "#src/window/picker-launch.ts";

import { startActivePings } from "./active-users.ts";
import { createPickerGuard } from "./picker-guard.ts";
import { runPicker } from "./picker-session.ts";
import {
  createInstallPort,
  createLogPort,
  createProfilesPort,
  createRealShell,
  createRuntimePort,
  createStartupPort
} from "./ports.ts";
import { runTray } from "./tray-session.ts";

const installCommands = {
  perform(extraExtensionIds: string[]) {
    const state = perform({ extraExtensionIds });
    registerProgram();
    return state;
  },
  remove() {
    remove();
    unregisterProgram();
  }
};

const programHooks: LifecycleHandlers = {
  install() {
    installCommands.perform([]);
  },
  updated() {
    registerProgram();
  },
  uninstall: () => installCommands.remove()
};

/** Steam runs `--install` once per version and `--uninstall` right before it deletes the library folder */
const steamHooks: LifecycleHandlers = {
  install() {
    registerSteamCopy();
  },
  async uninstall() {
    await stopRunning(createPresence());
    installCommands.remove();
    removeSteamCopies();
  }
};

/**
 * What the launcher or Steam asks of the app at an install, an update and an uninstall (`--install`, `--updated`,
 * `--uninstall`): the same work as the `install` and `uninstall` words, and a refreshed program entry after an update
 */
export function createLifecycleHandlers() {
  return IDENTITY.variant === VARIANT.STEAM ? steamHooks : programHooks;
}

/** The real command table: what `Program.cs` mapped each word to */
export function createHandlers({
  output,
  iconPath,
  workerPath
}: {
  output: CliOutput;
  iconPath: string;
  workerPath: string;
}) {
  const identity = IDENTITY;
  const presence = createPresence();
  const executablePath = launcherPath();

  const readPort = {
    journeys: () => readJourneys({ profile: "" }),
    tips: () => readTips({ profile: "" })
  };

  function openPickerWindow() {
    const worker = launchPickerWindow({
      workerPath,
      iconPath
    });
    return {
      focus: () => worker.postMessage("focus"),
      closed: new Promise<number>(resolve => worker.once("exit", resolve))
    };
  }

  const handlers: Record<Command, CommandHandler> = {
    [COMMAND.HOST]: () =>
      runHost({
        stdin: process.stdin,
        stdout: process.stdout,
        presence
      }),
    [COMMAND.INSTALL]: args =>
      runInstall({
        args,
        output,
        identity,
        install: installCommands
      }),
    [COMMAND.UNINSTALL]: () =>
      runUninstall({
        output,
        identity,
        install: installCommands
      }),
    [COMMAND.STATUS]: () =>
      runStatus({
        output,
        identity,
        status: {
          readInstall: () => readInstall(),
          isRunning: () => presence.isRunning(),
          askVersion: manifestPath => askRegisteredHostVersion({ manifestPath })
        }
      }),
    [COMMAND.START]: () =>
      runStart({
        output,
        identity,
        presence,
        shell: createRealShell(),
        executablePath
      }),
    [COMMAND.STOP]: () =>
      runStop({
        output,
        identity,
        presence
      }),
    [COMMAND.TRAY]() {
      if (isHandingOver()) {
        return handOver({ presence });
      }

      if (launchState().isRestarted) {
        writeLog({ message: "started again after an update" });
      }

      startActivePings();
      return runTray({
        options: {
          presence,
          install: createInstallPort(),
          startup: createStartupPort(),
          profiles: createProfilesPort(),
          log: createLogPort(),
          shell: createRealShell(),
          runtime: createRuntimePort(),
          identity: {
            displayName: identity.displayName,
            version: identity.version,
            authorUrl: identity.authorUrl,
            executablePath
          },
          iconPath
        }
      });
    },
    [COMMAND.RUN]: () =>
      runInConsole({
        output,
        identity,
        presence
      }),
    [COMMAND.READ]: () =>
      printJourneys({
        output,
        read: readPort
      }),
    [COMMAND.READ_TIPS]: () =>
      printTips({
        output,
        read: readPort
      }),
    [COMMAND.PROFILES]: () =>
      runPicker({
        profiles: createProfilesPort(),
        guard: createPickerGuard(),
        openWindow: openPickerWindow
      })
  };
  return handlers;
}
