import * as nodeFs from "node:fs";
import { basename, dirname, join, sep } from "node:path";

import { aliasPath, appDataDirectory, IDENTITY } from "#src/core/identity.ts";
import { APP_DIRECTORY_ENV, INSTALL_ROOT_ENV, LAUNCHER_FILE_NAME } from "#src/core/variants.ts";

import { createRegistry } from "./registry.ts";
import type { Registry } from "./registry.ts";

const APP_FOLDER = "app";
const LAUNCHER_ENV = "CYBER_JOURNEYS_LAUNCHER";
const PACKAGED_APPS_SEGMENT = String.raw`\WindowsApps`;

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

export function resolveContext(options: SetupOptions = {}) {
  const env = options.env ?? process.env;
  const identity = options.identity ?? IDENTITY;
  const executablePath = options.executablePath ?? launcherPath(env);
  const lowerExecutable = executablePath.toLowerCase();
  const versionsDirectory = join(appDataDirectory(env), APP_FOLDER);
  const hostDirectory = join(appDataDirectory(env), identity.hostFolder);
  const isInsidePackage = lowerExecutable.includes(PACKAGED_APPS_SEGMENT.toLowerCase());
  const isInsideCopy = lowerExecutable.startsWith(`${versionsDirectory.toLowerCase()}${sep}`);
  return {
    env,
    identity,
    executablePath,
    registry: options.registry ?? createRegistry(),
    fs: options.fs ?? nodeFs,
    hostDirectory,
    manifestPath: join(hostDirectory, `${identity.hostName}.json`),
    nativeMessagingKey: `Software\\Microsoft\\Edge\\NativeMessagingHosts\\${identity.hostName}`,
    versionsDirectory,
    copyDirectory: join(versionsDirectory, identity.version),
    copyPath: join(versionsDirectory, identity.version, basename(executablePath)),
    sourceDirectory: env[APP_DIRECTORY_ENV] ?? dirname(executablePath),
    isInsidePackage,
    isPackaged: isInsidePackage || isInsideCopy,
    aliasPathOf: (alias: string) =>
      aliasPath({
        alias,
        env
      })
  };
}
