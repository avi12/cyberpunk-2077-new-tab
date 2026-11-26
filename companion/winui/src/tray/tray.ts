import { balloons, createStandaloneTray, MenuColorScheme, menuIcons } from "winui-svelte/tray/standalone";
import type { MenuItem } from "winui-svelte/tray/standalone";

import type {
  Balloon,
  InstallPort,
  InstallResult,
  LogPort,
  PresencePort,
  ProfilesPort,
  RuntimePort,
  Scheduled,
  Scheduler,
  ShellPort,
  StartupPort,
  TrayHandle,
  TrayIdentity
} from "./ports.ts";
import { createTrayMenu, iconDirectoryOf } from "./tray-menu.ts";
import type { TrayMenuId } from "./tray-menu.ts";

const WINDOWS_STARTUP_SETTINGS = "ms-settings:startupapps";
const PICKER_ARGUMENT = "profiles";
const MILLISECONDS_PER_MINUTE = 60_000;
const MINUTES_PER_HOUR = 60;
const FIRST_UPDATE_CHECK_MINUTES = 2;
const UPDATE_CHECK_HOURS = 6;
const FIRST_UPDATE_CHECK_MILLISECONDS = FIRST_UPDATE_CHECK_MINUTES * MILLISECONDS_PER_MINUTE;
const UPDATE_CHECK_MILLISECONDS = UPDATE_CHECK_HOURS * MINUTES_PER_HOUR * MILLISECONDS_PER_MINUTE;

const ANNOUNCEMENTS = {
  startup: {
    logged: "connected to Edge on startup",
    failedLogged: "connect to Edge on startup",
    title: "Connected to Edge",
    failedTitle: "Could not connect to Edge",
    detail: "open a new tab - it fills itself in within a few seconds"
  },
  reconnect: {
    logged: "reconnected to Edge",
    failedLogged: "reconnect to Edge",
    title: "Reconnected to Edge",
    failedTitle: "Could not reconnect to Edge",
    detail: "an open new tab picks it up within a few seconds"
  }
} as const;

export type TrayFactory = (options: {
  icon: string;
  tooltip: string;
  ondoubleclick(): void;
  menu: readonly MenuItem<TrayMenuId>[];
}) => TrayHandle;

function createRealTray({ icon, tooltip, ondoubleclick, menu }: Parameters<TrayFactory>[0]) {
  return createStandaloneTray({
    icon,
    tooltip,
    ondoubleclick,
    menu,
    colorScheme: MenuColorScheme.SYSTEM,
    extras: [balloons, menuIcons]
  });
}

export interface TrayOptions {
  presence: PresencePort;
  install: InstallPort;
  startup: StartupPort;
  profiles: ProfilesPort;
  log: LogPort;
  shell: ShellPort;
  runtime: RuntimePort;
  identity: TrayIdentity;
  iconPath: string;
  quit(): void;
  createTray?: TrayFactory;
  scheduler?: Scheduler;
}

function defaultScheduler() {
  return {
    repeat({ firstMilliseconds, everyMilliseconds, run }: Parameters<Scheduler["repeat"]>[0]) {
      let interval: NodeJS.Timeout | undefined = undefined;
      const first = setTimeout(() => {
        run();
        interval = setInterval(run, everyMilliseconds);
      }, firstMilliseconds);
      return {
        stop() {
          clearTimeout(first);
          clearInterval(interval);
        }
      };
    }
  };
}

export async function startTray(options: TrayOptions) {
  const { presence, install, startup, profiles, log, shell, runtime, identity } = options;
  const scheduler = options.scheduler ?? defaultScheduler();
  const createTray = options.createTray ?? createRealTray;

  let tray: TrayHandle | undefined = undefined;
  let updateTimer: Scheduled | undefined = undefined;
  let stopUpdateListening: (() => void) | undefined = undefined;
  let profileWatch: { close(): void } | undefined = undefined;
  let isStopRequested = false;
  let isQuit = false;
  let isStartingWithWindows = false;

  function notify(balloon: Balloon) {
    tray?.notify(balloon);
  }

  function isProfileChoiceOffered() {
    return profiles.isChoosable(profiles.list());
  }

  function quit() {
    isStopRequested = true;

    const isUnableToQuit = isQuit || tray === undefined;
    if (isUnableToQuit) {
      return;
    }

    isQuit = true;
    updateTimer?.stop();
    stopUpdateListening?.();
    profileWatch?.close();
    presence.release();
    tray?.remove();
    log.write("tray stopped");
    options.quit();
  }

  function announce({ result, kind }: { result: InstallResult; kind: keyof typeof ANNOUNCEMENTS }) {
    const wording = ANNOUNCEMENTS[kind];
    if (!result.isConnected) {
      log.write(`could not ${wording.failedLogged} - ${result.detail}`);
      notify({
        title: wording.failedTitle,
        body: result.detail
      });
      return;
    }

    log.write(`${wording.logged} - ${result.detail}`);
    notify({
      title: wording.title,
      body: wording.detail
    });
  }

  function openProfiles() {
    if (!isProfileChoiceOffered()) {
      return;
    }

    shell.start({
      executable: identity.executablePath,
      argument: PICKER_ARGUMENT
    });
  }

  function openLogs() {
    const logPath = log.filePath();
    if (runtime.fileExists(logPath)) {
      shell.reveal(logPath);
      return;
    }

    const folder = logPath.slice(0, Math.max(logPath.lastIndexOf("\\"), logPath.lastIndexOf("/")));
    if (runtime.directoryExists(folder)) {
      shell.open(folder);
      return;
    }

    notify({
      title: "No logs yet",
      body: `nothing has been written to ${logPath}`
    });
  }

  function toggleStartup() {
    if (startup.isManagedByWindows()) {
      shell.open(WINDOWS_STARTUP_SETTINGS);
      return;
    }

    try {
      isStartingWithWindows = startup.set(!isStartingWithWindows);
      log.write(`start with Windows is ${isStartingWithWindows ? "on" : "off"}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      log.write(`could not change start with Windows - ${message}`);
      notify({
        title: "Could not change that",
        body: message
      });
    }
  }

  function checkForUpdate() {
    if (runtime.canUpdateItself) {
      void runtime.requestUpdateCheck().catch((error: unknown) => {
        log.write(`update check failed - ${error instanceof Error ? error.message : String(error)}`);
      });
      return;
    }

    void runtime.installedVersion().then(installed => {
      const isUpdated = installed.length > 0 && installed !== identity.version;
      if (isUpdated) {
        runtime.takeOverFromPackage();
      }
    });
  }

  log.write(`tray started - ${identity.displayName} ${identity.version}`);
  const isHolding = await presence.hold(quit);
  if (!isHolding) {
    return {
      isRunning: false,
      remove() {}
    };
  }

  isStartingWithWindows = startup.isEnabled();
  tray = createTray({
    icon: options.iconPath,
    tooltip: identity.displayName,
    ondoubleclick: openProfiles,
    menu: createTrayMenu({
      status: () => install.read().describe(),
      version: identity.version,
      isProfileChoiceOffered,
      isStartManagedByWindows: () => startup.isManagedByWindows(),
      isStartingWithWindows: () => isStartingWithWindows,
      iconDirectory: iconDirectoryOf(options.iconPath),
      reconnect: () =>
        announce({
          result: install.tryPerform(),
          kind: "reconnect"
        }),
      openProfiles,
      openLogs,
      toggleStartup,
      openAuthor: () => shell.open(identity.authorUrl),
      quit
    })
  });

  const isConnectNeeded = !install.read().isInstalled;
  if (isConnectNeeded) {
    announce({
      result: install.tryPerform(),
      kind: "startup"
    });
  }

  if (runtime.canUpdateItself) {
    stopUpdateListening = runtime.onUpdateAvailable(({ version }) => {
      log.write(`version ${version ?? "(unknown)"} is unpacked - restarting into it`);
      runtime.reload();
      quit();
    });
    void runtime.prune();
  }

  const isUpdateCheckWanted = install.read().isPackaged || runtime.canUpdateItself || runtime.isUpdatedBySteam === true;
  if (isUpdateCheckWanted) {
    updateTimer = scheduler.repeat({
      firstMilliseconds: FIRST_UPDATE_CHECK_MILLISECONDS,
      everyMilliseconds: UPDATE_CHECK_MILLISECONDS,
      run: checkForUpdate
    });
  }

  profileWatch = profiles.watch(() => profiles.settle(profiles.list()));

  if (isStopRequested) {
    quit();
  }

  return {
    isRunning: true,
    remove: quit
  };
}
