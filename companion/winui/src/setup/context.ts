import * as nodeFs from "node:fs";
import { basename, dirname, join, sep } from "node:path";

import { aliasPath, appDataDirectory, IDENTITY } from "#src/core/identity.ts";
import { APP_DIRECTORY_ENV, INSTALL_ROOT_ENV, LAUNCHER_FILE_NAME, VARIANT } from "#src/core/variants.ts";

import { createRegistry } from "./registry.ts";
import type { Registry } from "./registry.ts";

const APP_FOLDER = "app";
const STEAM_LAUNCHER_RECORD = "steam-launcher.txt";
const LAUNCHER_ENV = "CYBER_JOURNEYS_LAUNCHER";
const PACKAGED_APPS_SEGMENT = String.raw`\WindowsApps`;
const PUBLISHER_KEY = String.raw`Software\avi12`;

/** The app's own key below `HKCU`, which holds what the app keeps of its own (the install ID); uninstall removes it */
export function settingsKey(identity: Pick<typeof IDENTITY, "appDataFolder"> = IDENTITY) {
  return `${PUBLISHER_KEY}\\${identity.appDataFolder}`;
}

export type FileSystem = Pick<
  typeof nodeFs,
  "cpSync" | "existsSync" | "mkdirSync" | "readFileSync" | "readdirSync" | "rmSync" | "writeFileSync"
>;

export interface SetupOptions {
  env?: NodeJS.ProcessEnv;
  registry?: Registry;
  fs?: FileSystem;
  executablePath?: string;
  identity?: typeof IDENTITY;
}

/**
 * The executable that is the app: the launcher the package runs (it tells the app where it is through
 * the environment), else the process itself, which is Node in a dev run; in a per-user install the launcher
 * crate names the install root, and the answer is the launcher there, which never moves and starts the newest
 */
export function launcherPath(env: NodeJS.ProcessEnv = process.env) {
  const own = env[LAUNCHER_ENV] ?? process.execPath;
  const installRoot = env[INSTALL_ROOT_ENV];
  const rootLauncher = installRoot === undefined ? "" : join(installRoot, LAUNCHER_FILE_NAME);
  const isRootLauncherPresent = rootLauncher.length > 0 && nodeFs.existsSync(rootLauncher);
  return isRootLauncherPresent ? rootLauncher : own;
}

/** The launcher in the Steam library that the last hand-over recorded, while it is still there */
function recordedLauncher({ recordPath, fs }: { recordPath: string; fs: FileSystem }) {
  if (!fs.existsSync(recordPath)) {
    return undefined;
  }

  const launcher = String(fs.readFileSync(recordPath, "utf8"));
  return fs.existsSync(launcher) ? launcher : undefined;
}

export function resolveContext(options: SetupOptions = {}) {
  const env = options.env ?? process.env;
  const identity = options.identity ?? IDENTITY;
  const executablePath = options.executablePath ?? launcherPath(env);
  const lowerExecutable = executablePath.toLowerCase();
  const versionsDirectory = join(appDataDirectory(env), APP_FOLDER);
  const hostDirectory = join(appDataDirectory(env), identity.hostFolder);
  const isInsidePackage = lowerExecutable.includes(PACKAGED_APPS_SEGMENT.toLowerCase());
  const isInsideCopy = lowerExecutable.startsWith(`${versionsDirectory.toLowerCase()}${sep}`);
  const fileSystem = options.fs ?? nodeFs;
  const isSteamBuild = identity.variant === VARIANT.STEAM;
  const steamLauncherRecordPath = join(appDataDirectory(env), STEAM_LAUNCHER_RECORD);
  const steamLauncher = isSteamBuild
    ? recordedLauncher({
        recordPath: steamLauncherRecordPath,
        fs: fileSystem
      })
    : undefined;
  return {
    env,
    identity,
    executablePath,
    registry: options.registry ?? createRegistry(),
    fs: fileSystem,
    hostDirectory,
    manifestPath: join(hostDirectory, `${identity.hostName}.json`),
    nativeMessagingKey: `Software\\Microsoft\\Edge\\NativeMessagingHosts\\${identity.hostName}`,
    settingsKey: settingsKey(identity),
    versionsDirectory,
    copyDirectory: join(versionsDirectory, identity.version),
    copyPath: join(versionsDirectory, identity.version, basename(executablePath)),
    sourceDirectory: env[APP_DIRECTORY_ENV] ?? dirname(executablePath),
    isInsidePackage,
    isSteamBuild,
    /** Whether this process only copies itself out and starts the copy, so that it holds its own folder briefly */
    isHandingOver: isInsidePackage || (isSteamBuild && !isInsideCopy),
    /** Whether Edge and the login switch go through the package, which a Steam copy has none of */
    isPackaged: isInsidePackage || (isInsideCopy && !isSteamBuild),
    steamLauncherRecordPath,
    steamLauncher,
    /** What Windows starts at login: for a Steam copy the library's launcher, which picks up what Steam updated */
    startupPath: steamLauncher ?? executablePath,
    aliasPathOf: (alias: string) =>
      aliasPath({
        alias,
        env
      })
  };
}
