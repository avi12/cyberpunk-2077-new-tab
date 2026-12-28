import assert from "node:assert/strict";

import type { Balloon, ProfileEntry } from "#src/tray/ports.ts";
import type { TrayFactory, TrayOptions } from "#src/tray/tray.ts";
import { menuLines } from "#test/menu-lines.ts";

const IDENTITY = {
  displayName: "Cyber Journeys",
  version: "1.0.0",
  authorUrl: "https://avi12.com",
  executablePath: "C:\\app.exe"
};

export const LOG_PATH = "C:\\logs\\log.txt";

function ignore() {}

/** The tray over ports that record what reaches them */
export function setUpTray({
  isHeld = true,
  isInstalled = true,
  isPackaged = false,
  isConnected = true,
  profileCount = 2,
  hasLogFile = true,
  hasFolder = true,
  installedVersion = "1.0.0",
  isSelfUpdating = false
} = {}) {
  const events: string[] = [];
  const balloons: Balloon[] = [];
  let menu: Parameters<TrayFactory>[0]["menu"] = [];
  let onclick = ignore;
  let onStop = ignore;
  let notifyUpdate: (details: { version: string }) => void = ignore;
  const profiles: ProfileEntry[] = Array.from({ length: profileCount }, (_, index) => ({
    directory: `P${index}`,
    name: `N${index}`
  }));
  const options: TrayOptions = {
    presence: {
      hold(stop) {
        onStop = stop;
        events.push("hold");
        return Promise.resolve(isHeld);
      },
      release: () => events.push("release")
    },
    install: {
      read: () => ({
        isInstalled,
        isPackaged,
        describe: () => "state"
      }),
      tryPerform: () => ({
        isConnected,
        detail: "detail"
      })
    },
    startup: {
      isEnabled: () => false,
      isManagedByWindows: () => false,
      set: isEnabled => isEnabled
    },
    profiles: {
      list: () => profiles,
      isChoosable: list => list.length > 1,
      settle: () => "",
      write() {},
      clear() {},
      watch: () => ({ close: () => events.push("unwatch") })
    },
    log: {
      write: message => events.push(`log:${message}`),
      filePath: () => LOG_PATH
    },
    shell: {
      start: ({ executable, argument }) => events.push(`start:${executable} ${argument}`),
      open: target => events.push(`open:${target}`),
      reveal: target => events.push(`reveal:${target}`)
    },
    runtime: {
      canUpdateItself: isSelfUpdating,
      requestUpdateCheck() {
        events.push("check");
        return Promise.resolve();
      },
      onUpdateAvailable(listener) {
        notifyUpdate = listener;
        return () => events.push("unlisten");
      },
      reload: () => events.push("reload"),
      prune() {
        events.push("prune");
        return Promise.resolve();
      },
      installedVersion: () => Promise.resolve(installedVersion),
      takeOverFromPackage: () => events.push("takeover"),
      fileExists: () => hasLogFile,
      directoryExists: () => hasFolder
    },
    identity: IDENTITY,
    iconPath: "C:\\assets\\companion.ico",
    quit: () => events.push("quit"),
    createTray(trayOptions) {
      events.push(`icon:${trayOptions.tooltip}`);
      menu = trayOptions.menu;
      onclick = trayOptions.ondoubleclick;
      return {
        notify: balloon => balloons.push(balloon),
        remove: () => events.push("remove")
      };
    },
    scheduler: {
      repeat({ run, firstMilliseconds, everyMilliseconds }) {
        events.push(`schedule:${firstMilliseconds}:${everyMilliseconds}`);
        run();
        return { stop: () => events.push("unschedule") };
      }
    }
  };

  function lines() {
    return menuLines(menu);
  }

  function pick(id: string) {
    const line = lines().find(candidate => candidate.id === id);
    assert.ok(line && "select" in line);
    line.select();
  }

  return {
    options,
    events,
    balloons,
    pick,
    lines,
    profiles,
    announceUpdate: (version: string) => notifyUpdate({ version }),
    click: () => onclick(),
    stop: () => onStop()
  };
}
