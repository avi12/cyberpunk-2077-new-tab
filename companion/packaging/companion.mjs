/**
 * The one way to run the companion out of this checkout.
 *
 *   pnpm journeys            build it, connect it to Edge, and start it
 *   pnpm journeys:status     what it says about itself
 *   pnpm journeys:stop       switch it off without disconnecting it
 *   pnpm journeys:uninstall  disconnect it from Edge
 *
 * Every one of those builds first, because a command that runs the app you last built is a command
 * that lies to you after an edit. The build is incremental - unchanged sources relink in a couple of
 * seconds - so paying for it every time is cheaper than wondering.
 *
 * The extension needs nothing from this beyond the app being connected and running: the id it is
 * allowed for is pinned by the extension's own key, so a development build and a Store build are the
 * same id, and there is no second id to register.
 */

import { execFileSync } from "node:child_process";
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  renameSync,
  rmSync
} from "node:fs";
import { dirname, join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const PACKAGING_DIR = dirname(fileURLToPath(import.meta.url));
const COMPANION_DIR = join(PACKAGING_DIR, "..");
const PROJECT_DIR = join(COMPANION_DIR, "dotnet");

/** Where a checkout keeps the built app, beside the project rather than deep inside its output. */
const BIN_DIR = join(COMPANION_DIR, "bin");

/** Where files a running host still has open are moved, so a build can take their place. */
const HELD_DIR = join(COMPANION_DIR, ".held");

const EXECUTABLE = "cyber-journeys.exe";

/** Setting it up from nothing, which is what someone with a fresh checkout means by "run it". */
const SET_UP = ["install", "start"];

const EXECUTABLE_PATH = join(BIN_DIR, EXECUTABLE);

/**
 * A running app holds its own executable open, so a build cannot replace the file underneath it.
 *
 * Which way that is resolved depends on what was asked for. Setting the app up ends with it running,
 * so it is stopped first and the build gets the file to itself - that is the loop after an edit, and
 * it must end with the app you just wrote. Anything else is a question about the app that is already
 * there, and bouncing it to answer one would be a strange way to be asked the time: the build is
 * attempted, and a locked file leaves the last one in place with a line saying so.
 */
function publish({ isReplacing }) {
  mkdirSync(BIN_DIR, { recursive: true });

  if (isReplacing) {
    moveHeldFilesAside();
  }

  try {
    execFileSync("dotnet", ["publish", PROJECT_DIR, "-c", "Release", "-o", BIN_DIR, "--nologo"], {
      stdio: "inherit"
    });
  } catch (error) {
    if (isReplacing || !existsSync(EXECUTABLE_PATH)) {
      throw error;
    }

    console.log(`kept the ${EXECUTABLE} already built - the running app has the file open`);
  }

  if (!existsSync(EXECUTABLE_PATH)) {
    throw new Error(`the build produced no ${EXECUTABLE} - looked in ${BIN_DIR}`);
  }

  return EXECUTABLE_PATH;
}

/**
 * Stopping the app is not the end of everything running out of `bin`: a browser holding a watch keeps
 * a host waiting there for the app to come back, and that host is what tells an open new tab the
 * moment it does. Killing it would cost exactly that, so its files are moved instead - Windows lets a
 * running executable be renamed, just not overwritten - and the build lands in the space they left.
 *
 * The host wakes when the new build starts, says so, and exits, and the watch the browser opens in
 * its place is spawned from the new build. What it left behind is cleared on the next run, once
 * nothing has it open.
 */
function moveHeldFilesAside() {
  mkdirSync(HELD_DIR, { recursive: true });
  for (const name of readdirSync(HELD_DIR)) {
    removeUnlessHeld(join(HELD_DIR, name));
  }

  const stamp = Date.now();
  for (const entry of readdirSync(BIN_DIR, { withFileTypes: true })) {
    const path = join(BIN_DIR, entry.name);
    const isHeld = entry.isFile() && !isWritable(path);
    if (isHeld) {
      renameSync(path, join(HELD_DIR, `${stamp}-${entry.name}`));
    }
  }
}

function removeUnlessHeld(path) {
  try {
    rmSync(path, { force: true });
  } catch {
    // Still open in a host that has not woken yet - the next run gets it.
  }
}

function isWritable(path) {
  try {
    closeSync(openSync(path, "r+"));

    return true;
  } catch {
    return false;
  }
}

/**
 * The app is a windowed binary, so it writes to the console it was started from rather than to a
 * pipe - which is exactly what is wanted here, and why nothing tries to capture its output.
 */
function run(executablePath, args) {
  execFileSync(executablePath, args, { stdio: "inherit" });
}

const args = process.argv.slice(2);
const isSettingUp = args.length === 0;
// Stopped with the executable that is there, before the build replaces it. An app that is not
// running says so and nothing else happens, which is the honest thing for it to say.
if (isSettingUp && existsSync(EXECUTABLE_PATH)) {
  run(EXECUTABLE_PATH, ["stop"]);
}

const executablePath = publish({ isReplacing: isSettingUp });

for (const command of isSettingUp ? SET_UP.map(command => [command]) : [args]) {
  run(executablePath, command);
}
