#!/usr/bin/env node
/**
 * The app's front door.
 *
 *   cyberpunk-journeys install     connect it to Edge
 *   cyberpunk-journeys uninstall   disconnect it again
 *   cyberpunk-journeys status      whether Edge can currently reach it, and which build it spawns
 *   cyberpunk-journeys start       start the app, so Edge is answered again
 *   cyberpunk-journeys stop        ask it to quit, which switches the feature off
 *   cyberpunk-journeys run         hold it open in this console instead, with no tray icon
 *   cyberpunk-journeys read        print the journeys it would hand over, as JSON
 *   cyberpunk-journeys read-tips   print the Copilot tips it would hand over, as JSON
 *
 * Being connected to Edge and being running are two different things: `install` puts the app where
 * Edge can find it, and only a running app answers what Edge asks. `start` and `stop` are that
 * second switch, and `status` says which way both are set.
 *
 * `install` accepts `--extension-id <id>` (repeatable) to additionally allow a development build of
 * the extension, which is loaded from a different key and so has a different id.
 *
 * The packaged app launches `install --packaged --hold`. `--packaged` says the payload is inside an
 * MSIX, which changes the path Edge is pointed at; `--hold` keeps the window open until a key is
 * pressed, because a console that reports and vanishes in the same frame has reported nothing.
 */

import { APP_DIR } from "./identity.mjs";
import { install, status, uninstall } from "./install.mjs";
import { readJourneys } from "./journeys.mjs";
import { holdPresence, isRunning, requestStop } from "./presence.mjs";
import { askRegisteredHostVersion } from "./registered-host.mjs";
import { readTips } from "./tips.mjs";
import { APP_NAME, VERSION } from "./version.mjs";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";
import { setTimeout as delay } from "node:timers/promises";

const JSON_INDENT = 2;
const HOLD_FLAG = "--hold";
const PACKAGED_FLAG = "--packaged";

/** The resident app: the tray icon is its face, and holding presence is its job. */
const RESIDENT_SCRIPT = "tray.mjs";

/** Long enough for a cold Node to claim the pipe, short enough to never feel stuck. */
const PRESENCE_WAIT_MS = 5000;
const PRESENCE_POLL_MS = 100;

const [command = "status", ...args] = process.argv.slice(2);

function extraExtensionIds() {
  return args.flatMap((arg, i) => (arg === "--extension-id" && args[i + 1] ? [args[i + 1]] : []));
}

function runInstall() {
  const installed = install({
    extraExtensionIds: extraExtensionIds(),
    packaged: args.includes(PACKAGED_FLAG)
  });
  console.log(`${APP_NAME} ${VERSION} is connected to Edge`);
  console.log(`  manifest  : ${installed.manifestPath}`);
  console.log(`  host      : ${installed.hostEntry}`);
  console.log(`  packaged  : ${installed.packaged ? "yes" : "no"}`);
  console.log(`  extensions: ${installed.extensionIds.join(", ")}`);
  console.log("an open new tab picks it up within a few seconds - no restart");
}

/**
 * Both versions, side by side. This checkout is not necessarily the app Edge would spawn - installed
 * from the Store, the registered launcher belongs to whatever build is installed - so the running
 * host is asked rather than assumed, and a mismatch is there to be seen.
 */
async function runStatus() {
  const current = status();
  const isAppRunning = await isRunning();
  const host = await askRegisteredHostVersion(current.registeredManifestPath);
  const reported = host.version ?? `not reached - ${host.error}`;

  console.log(`${APP_NAME} ${VERSION}`);
  console.log(`  connected   : ${current.installed ? "yes" : "no"}`);
  console.log(`  app         : ${isAppRunning ? "running" : "not running"}`);
  console.log(`  manifest    : ${current.manifestPath}`);
  console.log(`  registered  : ${current.registeredManifestPath || "nothing"}`);
  console.log(`  host        : ${current.hostEntry}`);
  console.log(`  packaged    : ${current.packaged ? "yes" : "no"}`);
  console.log(`  extension id: ${current.extensionId}`);
  console.log(`  this build  : ${VERSION}`);
  console.log(`  running host: ${reported}`);

  if (!current.installed) {
    console.log(`run "${APP_NAME} install" to connect it`);
    return;
  }

  if (!isAppRunning) {
    console.log(`run "${APP_NAME} start" to start it - Edge is told no until then`);
  }

  if (host.version && host.version !== VERSION) {
    console.log(`heads up: Edge would spawn ${host.version}, not the ${VERSION} in this folder`);
  }
}

/** Presence is the only thing either side of a start or a stop is believed on, so it is watched. */
async function waitForPresence({ isExpectedRunning }) {
  const deadline = Date.now() + PRESENCE_WAIT_MS;
  while (Date.now() < deadline) {
    if (await isRunning() === isExpectedRunning) {
      return true;
    }

    await delay(PRESENCE_POLL_MS);
  }

  return false;
}

/**
 * Detached and unreferenced, so the app outlives the console that started it - the point of it is to
 * still be there tomorrow.
 */
async function runStart() {
  if (await isRunning()) {
    console.log(`${APP_NAME} is already running`);
    return;
  }

  const residentPath = join(APP_DIR, "src", RESIDENT_SCRIPT);
  if (!existsSync(residentPath)) {
    throw new Error(`there is no app to start - ${residentPath} is missing`);
  }

  spawn(process.execPath, [residentPath], {
    detached: true,
    stdio: "ignore",
    windowsHide: true
  }).unref();

  if (!await waitForPresence({ isExpectedRunning: true })) {
    throw new Error(`${APP_NAME} was started but never answered`);
  }

  console.log(`${APP_NAME} is running - Edge is answered again`);
}

async function runStop() {
  if (!await isRunning()) {
    console.log(`${APP_NAME} is not running`);
    return;
  }

  if (!await requestStop()) {
    throw new Error(`${APP_NAME} is running but does not take a stop`);
  }

  if (!await waitForPresence({ isExpectedRunning: false })) {
    throw new Error(`${APP_NAME} took the stop but is still running`);
  }

  console.log(`${APP_NAME} has stopped - Edge is told no until it is started again`);
}

/** The app minus the tray icon: what a person runs to watch it work, or to keep it alive without one. */
async function runInConsole() {
  const stopped = Promise.withResolvers();
  const presence = await holdPresence({
    async onStopRequested() {
      await presence.release();
      stopped.resolve();
    }
  });
  if (!presence.isHeld) {
    console.log(`${APP_NAME} is already running`);
    return;
  }

  console.log(`${APP_NAME} ${VERSION} is running - ctrl+c, or "${APP_NAME} stop", ends it`);
  await stopped.promise;
  console.log(`${APP_NAME} has stopped`);
}

const commands = {
  install: runInstall,
  uninstall() {
    uninstall();
    console.log(`${APP_NAME} is disconnected from Edge`);
  },
  status: runStatus,
  start: runStart,
  stop: runStop,
  run: runInConsole,
  read() {
    console.log(JSON.stringify(readJourneys(""), null, JSON_INDENT));
  },
  "read-tips"() {
    console.log(JSON.stringify(readTips(""), null, JSON_INDENT));
  }
};

/** Only worth waiting on a key press when there is someone at a keyboard to press one. */
function hold() {
  if (!args.includes(HOLD_FLAG) || !process.stdin.isTTY) {
    return Promise.resolve();
  }

  console.log("press any key to close");
  process.stdin.setRawMode(true);
  process.stdin.resume();

  return new Promise(resolve => process.stdin.once("data", resolve));
}

const run = commands[command];
if (!run) {
  console.error(`unknown command "${command}" - expected one of: ${Object.keys(commands).join(", ")}`);
  process.exit(1);
}

try {
  await run();
} catch (error) {
  console.error(String(error?.message ?? error));
  await hold();
  process.exit(1);
}

await hold();
process.exit(0);
