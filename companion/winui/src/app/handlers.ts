import { launchState } from "winui-svelte/updater";
import type { LifecycleHandlers } from "winui-svelte/updater";

import { COMMAND } from "../cli/command.ts";
import type { Command } from "../cli/command.ts";
import type { CommandHandler } from "../cli/dispatch.ts";
import type { CliOutput } from "../cli/environment.ts";
import { runInstall, runUninstall } from "../cli/install.ts";
import { runInConsole, runStart, runStop } from "../cli/lifecycle.ts";
import { printJourneys, printTips } from "../cli/read.ts";
import { runStatus } from "../cli/status.ts";
import { runHost } from "../core/host.ts";
import { IDENTITY } from "../core/identity.ts";
import { readJourneys } from "../core/journeys.ts";
import { writeLog } from "../core/log.ts";
import { createPresence } from "../core/presence.ts";
import { readTips } from "../core/tips.ts";
import { launcherPath } from "../setup/context.ts";
import { perform, readInstall, remove } from "../setup/install.ts";
import { registerProgram, unregisterProgram } from "../setup/program-entry.ts";
import { askRegisteredHostVersion } from "../setup/registered-host.ts";
import { handOver, isInsidePackage } from "../setup/runtime.ts";
import { launchPickerWindow } from "../window/picker-launch.ts";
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

/**
 * What the launcher asks of the app at an install, an update and an uninstall (`--install`, `--updated`,
 * `--uninstall`): the same work as the `install` and `uninstall` words, and a refreshed program entry after an update
 */
export function createLifecycleHandlers() {
  const handlers: LifecycleHandlers = {
    install() {
      installCommands.perform([]);
    },
    updated() {
      registerProgram();
    },
    uninstall: () => installCommands.remove()
  };
  return handlers;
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

  async function askVersionOf(manifestPath: string) {
    const answer = await askRegisteredHostVersion(manifestPath);
    return "version" in answer ? { version: answer.version } : { error: "error" in answer ? answer.error : "" };
  }

  const readPort = {
    journeys: () => readJourneys(""),
    tips: () => readTips("")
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
    [COMMAND.host]: () =>
      runHost({
        stdin: process.stdin,
        stdout: process.stdout,
        presence
      }),
    [COMMAND.install]: args =>
      runInstall({
        args,
        output,
        identity,
        install: installCommands
      }),
    [COMMAND.uninstall]: () =>
      runUninstall({
        output,
        identity,
        install: installCommands
      }),
    [COMMAND.status]: () =>
      runStatus({
        output,
        identity,
        status: {
          readInstall: () => readInstall(),
          isRunning: () => presence.isRunning(),
          askVersion: askVersionOf
        }
      }),
    [COMMAND.start]: () =>
      runStart({
        output,
        identity,
        presence,
        shell: createRealShell(),
        executablePath
      }),
    [COMMAND.stop]: () =>
      runStop({
        output,
        identity,
        presence
      }),
    [COMMAND.tray]() {
      if (isInsidePackage()) {
        return handOver({ presence });
      }

      if (launchState().isRestarted) {
        writeLog("started again after an update");
      }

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
    [COMMAND.run]: () =>
      runInConsole({
        output,
        identity,
        presence
      }),
    [COMMAND.read]: () =>
      printJourneys({
        output,
        read: readPort
      }),
    [COMMAND.readTips]: () =>
      printTips({
        output,
        read: readPort
      }),
    [COMMAND.profiles]: () =>
      runPicker({
        profiles: createProfilesPort(),
        guard: createPickerGuard(),
        openWindow: openPickerWindow
      })
  };
  return handlers;
}
