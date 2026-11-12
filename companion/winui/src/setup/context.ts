import { aliasPath, appDataDirectory, IDENTITY } from "../core/identity.ts";
import { createRegistry } from "./registry.ts";
import type { Registry } from "./registry.ts";
import * as nodeFs from "node:fs";
import { basename, dirname, join } from "node:path";

const APP_FOLDER = "app";
const LAUNCHER_ENV = "CYBER_JOURNEYS_LAUNCHER";
const APP_DIRECTORY_ENV = "CYBER_JOURNEYS_APP_DIR";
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
 * the environment), else the process itself, which is Node in a dev run
 */
export function launcherPath(env: NodeJS.ProcessEnv = process.env) {
  return env[LAUNCHER_ENV] ?? process.execPath;
}

export function resolveContext(options: SetupOptions = {}) {
  const env = options.env ?? process.env;
  const identity = options.identity ?? IDENTITY;
  const executablePath = options.executablePath ?? launcherPath(env);
  const lowerExecutable = executablePath.toLowerCase();
  const versionsDirectory = join(appDataDirectory(env), APP_FOLDER);
  const hostDirectory = join(appDataDirectory(env), identity.hostFolder);
  const isInsidePackage = lowerExecutable.includes(PACKAGED_APPS_SEGMENT.toLowerCase());
  const isInsideCopy = lowerExecutable.startsWith(versionsDirectory.toLowerCase());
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
    aliasPathOf: (alias: string) => aliasPath(alias, env)
  };
}
