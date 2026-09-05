/**
 * Registering and unregistering the app with Edge.
 *
 * Every `reg` here is spawned with `windowsHide`, because `reg` is a console program and a resident
 * app that reads the registry to draw its own menu would otherwise flash a console window at the
 * reader each time it looked.
 *
 * Edge finds a native messaging host through a registry pointer under `HKCU`, which names a manifest
 * that in turn names an executable. Both of those are written into `APP_DATA_DIR`: packaged, the app
 * cannot write next to itself, and Edge cannot read what is next to it either.
 *
 * Packaged for the Microsoft Store this has to run unvirtualized, or the registry write lands in the
 * package's private hive where Edge cannot see it - see PACKAGING.md.
 */

import { nodeArguments } from "./bootstrap.mjs";
import { IS_SUPPORTED_PLATFORM, NATIVE_MESSAGING_KEY } from "./edge-paths.mjs";
import {
  APP_DATA_DIR,
  APP_DIR,
  EXTENSION_ID,
  HOST_ALIAS,
  HOST_DESCRIPTION,
  HOST_NAME,
  LOCAL_APP_DATA
} from "./identity.mjs";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync
} from "node:fs";
import { join } from "node:path";
import process from "node:process";

const MINIMUM_NODE = {
  major: 22,
  minor: 5
};

const hostScriptPath = join(APP_DIR, "src", "host.mjs");
const launcherPath = join(APP_DATA_DIR, "launch-host.bat");
const manifestPath = join(APP_DATA_DIR, `${HOST_NAME}.json`);

/** Where Windows puts an app execution alias: on `PATH`, readable, and stable across updates. */
const aliasHostPath = join(LOCAL_APP_DATA, "Microsoft", "WindowsApps", HOST_ALIAS);

function assertPlatform() {
  if (!IS_SUPPORTED_PLATFORM) {
    throw new Error(`Edge only stores journeys on Windows, not on ${process.platform}`);
  }
}

function assertNodeVersion() {
  const [major, minor] = process.versions.node.split(".").map(Number);
  if (major < MINIMUM_NODE.major || (major === MINIMUM_NODE.major && minor < MINIMUM_NODE.minor)) {
    throw new Error(
      `Node ${process.versions.node} is running this, but node:sqlite needs >= ${MINIMUM_NODE.major}.${MINIMUM_NODE.minor}`
    );
  }
}

/**
 * The one line Edge spawns. It has to be a plain path Edge can read, and a native messaging manifest
 * carries no arguments, so the arguments live in the launcher.
 *
 * Packaged, the payload sits under `WindowsApps`, which Edge is not allowed to read, so the launcher
 * calls the app execution alias the package publishes for exactly this. Unpackaged there is no
 * alias, and the running Node is baked in instead - the app then never depends on whatever `PATH`
 * Edge happens to spawn it with. Either way the script is found relative to the executable rather
 * than named outright, so an update that moves the payload cannot leave a dangling path behind.
 */
function writeLauncher(packaged) {
  const command = packaged
    ? `"${aliasHostPath}" ${nodeArguments({ script: "host.mjs" })}`
    : `"${process.execPath}" "${hostScriptPath}"`;

  writeFileSync(launcherPath, `@echo off\r\n${command}\r\n`, "utf8");

  return launcherPath;
}

function writeManifest({ extensionIds, hostEntry }) {
  const manifest = {
    name: HOST_NAME,
    description: HOST_DESCRIPTION,
    path: hostEntry,
    type: "stdio",
    allowed_origins: extensionIds.map(id => `chrome-extension://${id}/`)
  };
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
}

/**
 * The permanent extension id is the only origin that normally matters. Extra ids are for a
 * development build loaded from a different key, not for opening the app up to anything else.
 *
 * `packaged` comes from the package manifest, which is the only thing that knows the app was
 * installed from its `.msix` - and knows it without having to guess from a path.
 */
export function install({ extraExtensionIds = [], packaged = false } = {}) {
  assertPlatform();
  assertNodeVersion();

  const extensionIds = [EXTENSION_ID, ...extraExtensionIds];
  mkdirSync(APP_DATA_DIR, { recursive: true });
  const hostEntry = writeLauncher(packaged);
  writeManifest({
    extensionIds,
    hostEntry
  });
  execFileSync("reg", ["add", NATIVE_MESSAGING_KEY, "/ve", "/t", "REG_SZ", "/d", manifestPath, "/f"], {
    stdio: "ignore",
    windowsHide: true
  });

  return {
    manifestPath,
    hostEntry,
    packaged,
    extensionIds
  };
}

export function uninstall() {
  try {
    execFileSync("reg", ["delete", NATIVE_MESSAGING_KEY, "/f"], {
      stdio: "ignore",
      windowsHide: true
    });
  } catch {
    // The key is already gone, which is the state this asked for.
  }

  for (const file of [manifestPath, launcherPath]) {
    rmSync(file, { force: true });
  }
}

/** What Edge would find right now, read back rather than assumed. */
export function status() {
  const registered = registeredManifestPath();

  return {
    installed: registered === manifestPath && existsSync(launcherPath),
    registeredManifestPath: registered,
    manifestPath,
    hostEntry: writtenHostEntry(),
    extensionId: EXTENSION_ID
  };
}

/** The launcher the last install pointed Edge at, taken from the manifest rather than recomputed. */
function writtenHostEntry() {
  if (!existsSync(manifestPath)) {
    return "";
  }

  return JSON.parse(readFileSync(manifestPath, "utf8")).path;
}

function registeredManifestPath() {
  try {
    const output = execFileSync("reg", ["query", NATIVE_MESSAGING_KEY, "/ve"], {
      encoding: "utf8",
      windowsHide: true,
      // A missing key is the ordinary "not connected yet" answer, not something to print.
      stdio: ["ignore", "pipe", "ignore"]
    });

    // `reg query` answers with a blank line, the key, then "(Default)  REG_SZ  <value>".
    const valueLine = output.split(/\r?\n/).find(line => line.includes("REG_SZ"));

    return valueLine?.split(/\s{2,}/).at(-1)?.trim() ?? "";
  } catch {
    return "";
  }
}
