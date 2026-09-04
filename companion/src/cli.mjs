#!/usr/bin/env node
/**
 * The app's front door.
 *
 *   cyberpunk-journeys install     connect it to Edge
 *   cyberpunk-journeys uninstall   disconnect it again
 *   cyberpunk-journeys status      whether Edge can currently reach it, and which build it spawns
 *   cyberpunk-journeys read        print the journeys it would hand over, as JSON
 *   cyberpunk-journeys read-tips   print the Copilot tips it would hand over, as JSON
 *
 * `install` accepts `--extension-id <id>` (repeatable) to additionally allow a development build of
 * the extension, which is loaded from a different key and so has a different id.
 *
 * The packaged app launches `install --packaged --hold`. `--packaged` says the payload is inside an
 * MSIX, which changes the path Edge is pointed at; `--hold` keeps the window open until a key is
 * pressed, because a console that reports and vanishes in the same frame has reported nothing.
 */

import { install, status, uninstall } from "./install.mjs";
import { readJourneys } from "./journeys.mjs";
import { askRegisteredHostVersion } from "./registered-host.mjs";
import { readTips } from "./tips.mjs";
import { APP_NAME, VERSION } from "./version.mjs";
import process from "node:process";

const JSON_INDENT = 2;
const HOLD_FLAG = "--hold";
const PACKAGED_FLAG = "--packaged";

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
  const host = await askRegisteredHostVersion(current.registeredManifestPath);
  const reported = host.version ?? `not reached - ${host.error}`;

  console.log(`${APP_NAME} ${VERSION}`);
  console.log(`  connected   : ${current.installed ? "yes" : "no"}`);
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

  if (host.version && host.version !== VERSION) {
    console.log(`heads up: Edge would spawn ${host.version}, not the ${VERSION} in this folder`);
  }
}

const commands = {
  install: runInstall,
  uninstall() {
    uninstall();
    console.log(`${APP_NAME} is disconnected from Edge`);
  },
  status: runStatus,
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
