import { spawn } from "node:child_process";

import { writeLog } from "#src/core/log.ts";

import { resolveContext } from "./context.ts";
import type { SetupOptions } from "./context.ts";
import { readInstall } from "./install.ts";
import { askRegisteredHostVersion } from "./registered-host.ts";
import type { AskOptions } from "./registered-host.ts";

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
  const child = spawn(file, [argument], {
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
    force: true
  });
  context.fs.writeFileSync(completedPath, context.identity.version, { encoding: "utf8" });
  return context.copyPath;
}

function removeOtherVersions(options: SetupOptions) {
  const context = resolveContext(options);
  if (!context.fs.existsSync(context.versionsDirectory)) {
    return;
  }

  const entries = context.fs.readdirSync(context.versionsDirectory, { withFileTypes: true });
  for (const entry of entries) {
    const isOther = entry.isDirectory() && entry.name !== context.identity.version;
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
 * Whether this process is the one Windows started out of the package, the
 * only one that hands over; not the same question as `readInstall(...).isPackaged`
 */
export function isInsidePackage(options: SetupOptions = {}) {
  return resolveContext(options).isInsidePackage;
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
  const running = await runningVersion(presence);
  const isCurrent = running === context.identity.version;
  if (isCurrent) {
    return 0;
  }

  const copyPath = ensureCopy(options);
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
  removeOtherVersions(options);
  return 0;
}

/**
 * Hands the running app back to the package through its alias, which starts
 * a launcher that stops whatever runs; nothing is awaited
 */
export function takeOverFromPackage(options: RuntimeOptions = {}) {
  const context = resolveContext(options);
  const alias = context.aliasPathOf(context.identity.hostAlias);
  if (!context.fs.existsSync(alias)) {
    return;
  }

  const log = options.log ?? (message => writeLog({ message }));
  const startDetached = options.startDetached ?? startDetachedReal;
  log(`a newer build is installed - handing back to ${alias}`);
  startDetached({
    file: alias,
    argument: TRAY_ARGUMENT
  });
}

/** The version the registered host reports, or an empty string when there is nothing to ask */
export async function installedVersion(options: AskOptions = {}) {
  const answer = await askRegisteredHostVersion({
    manifestPath: readInstall(options).registeredManifestPath,
    options
  });
  return "version" in answer ? answer.version : "";
}
