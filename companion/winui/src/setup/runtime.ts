import { spawn } from "node:child_process";
import { basename, dirname } from "node:path";

import { readPayloadIdentity } from "#src/core/identity.ts";
import { writeLog } from "#src/core/log.ts";
import { APP_DIRECTORY_ENV, REDIST_FOLDER } from "#src/core/variants.ts";

import { resolveContext } from "./context.ts";
import type { SetupOptions } from "./context.ts";
import { perform, readInstall } from "./install.ts";
import { askRegisteredHostVersion } from "./registered-host.ts";
import type { AskOptions } from "./registered-host.ts";
import { isStartWithWindowsEnabled, setStartWithWindows } from "./startup.ts";

const COMPLETE_MARKER = ".complete";
const TRAY_ARGUMENT = "tray";

export interface RuntimePresence {
  ask(word: "version"): Promise<string>;
  requestStop(): Promise<boolean>;
  waitUntilRunning(isRunning: boolean): Promise<boolean>;
}

export type RuntimeOptions = SetupOptions & {
  startDetached?: (command: { file: string; argument: string }) => void;
  log?: (message: string) => void;
};

function startDetachedReal({ file, argument }: { file: string; argument: string }) {
  // A child keeps its working directory open, which must not be the folder being handed over from
  const child = spawn(file, [argument], {
    cwd: dirname(file),
    detached: true,
    stdio: "ignore",
    windowsHide: true
  });
  child.once("error", () => undefined);
  child.unref();
}

async function runningVersion(presence: RuntimePresence) {
  try {
    return await presence.ask("version");
  } catch {
    return "";
  }
}

/** Asks a running tray to stop and waits until it has; false when it would not */
export async function stopRunning(presence: Pick<RuntimePresence, "requestStop" | "waitUntilRunning">) {
  return (await presence.requestStop()) && (await presence.waitUntilRunning(false));
}

function ensureCopy(options: SetupOptions) {
  const context = resolveContext(options);
  const completedPath = `${context.copyDirectory}\\${COMPLETE_MARKER}`;
  if (context.fs.existsSync(completedPath)) {
    return context.copyPath;
  }

  if (context.fs.existsSync(context.copyDirectory)) {
    context.fs.rmSync(context.copyDirectory, {
      recursive: true,
      force: true
    });
  }

  context.fs.cpSync(context.sourceDirectory, context.copyDirectory, {
    recursive: true,
    force: true,
    filter: source => basename(source) !== REDIST_FOLDER
  });
  context.fs.writeFileSync(completedPath, context.identity.version, { encoding: "utf8" });
  return context.copyPath;
}

function removeVersions({ options, keptVersion }: { options: SetupOptions; keptVersion?: string }) {
  const context = resolveContext(options);
  if (!context.fs.existsSync(context.versionsDirectory)) {
    return;
  }

  const entries = context.fs.readdirSync(context.versionsDirectory, { withFileTypes: true });
  for (const entry of entries) {
    const isOther = entry.isDirectory() && entry.name !== keptVersion;
    if (!isOther) {
      continue;
    }

    try {
      context.fs.rmSync(`${context.versionsDirectory}\\${entry.name}`, {
        recursive: true,
        force: true
      });
    } catch {
      continue;
    }
  }
}

/**
 * Whether this process was started out of the package or the Steam library, the
 * only ones that hand over; not the same question as `readInstall(...).isPackaged`
 */
export function isHandingOver(options: SetupOptions = {}) {
  return resolveContext(options).isHandingOver;
}

/**
 * What Steam's install script runs, once per version, and what every start out of the library repeats: copies the
 * build out, records the library's launcher, points Edge at the copy and moves an existing login entry to the library
 */
export function registerSteamCopy(options: SetupOptions = {}) {
  const context = resolveContext(options);
  const copyPath = ensureCopy(options);
  context.fs.writeFileSync(context.steamLauncherRecordPath, context.executablePath, { encoding: "utf8" });
  perform({
    ...options,
    executablePath: copyPath
  });

  if (isStartWithWindowsEnabled(options)) {
    setStartWithWindows({
      isEnabled: true,
      options
    });
  }

  return copyPath;
}

/** Deletes what `registerSteamCopy` left outside the library; a copy Edge's host still holds open stays */
export function removeSteamCopies(options: SetupOptions = {}) {
  const context = resolveContext(options);
  removeVersions({ options });
  context.fs.rmSync(context.steamLauncherRecordPath, { force: true });
}

/**
 * Hands the tray over to a copy of this build outside the package: copies the
 * install tree to `app\<version>`, asks an older tray to stop, starts the copy
 * with the word `tray`, then removes other versions; a tray of this same
 * version already running means nothing happens
 */
export async function handOver({ presence, ...options }: RuntimeOptions & { presence: RuntimePresence }) {
  const context = resolveContext(options);
  const log = options.log ?? (message => writeLog({ message }));
  const startDetached = options.startDetached ?? startDetachedReal;
  const steamCopyPath = context.isSteamBuild ? registerSteamCopy(options) : undefined;
  const running = await runningVersion(presence);
  const isCurrent = running === context.identity.version;
  if (isCurrent) {
    return 0;
  }

  const copyPath = steamCopyPath ?? ensureCopy(options);
  const isNothingRunning = running.length === 0;
  const isStopped = isNothingRunning || (await stopRunning(presence));
  if (!isStopped) {
    throw new Error(`${context.identity.appName} ${running} is running and would not stop`);
  }

  log(`handing the tray over to ${copyPath}`);
  startDetached({
    file: copyPath,
    argument: TRAY_ARGUMENT
  });
  removeVersions({
    options,
    keptVersion: context.identity.version
  });
  return 0;
}

/**
 * Hands the running app back to the package through its alias, or to the Steam library's launcher, either of which
 * stops whatever runs; nothing is awaited
 */
export function takeOverFromPackage(options: RuntimeOptions = {}) {
  const context = resolveContext(options);
  const source = context.steamLauncher ?? context.aliasPathOf(context.identity.hostAlias);
  if (!context.fs.existsSync(source)) {
    return;
  }

  const log = options.log ?? (message => writeLog({ message }));
  const startDetached = options.startDetached ?? startDetachedReal;
  log(`a newer build is installed - handing back to ${source}`);
  startDetached({
    file: source,
    argument: TRAY_ARGUMENT
  });
}

/** The version Steam's library holds, else the one the registered host reports, or an empty string when there is nothing to ask */
export async function installedVersion(options: AskOptions = {}) {
  const { steamLauncher } = resolveContext(options);
  const isSteamCopy = steamLauncher !== undefined;
  if (isSteamCopy) {
    return readPayloadIdentity({ [APP_DIRECTORY_ENV]: dirname(steamLauncher) }).version ?? "";
  }

  const answer = await askRegisteredHostVersion({
    manifestPath: readInstall(options).registeredManifestPath,
    options
  });
  return "version" in answer ? answer.version : "";
}
