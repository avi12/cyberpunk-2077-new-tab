/**
 * Asking the host Edge would actually spawn what version it is.
 *
 * The app in this tree and the app registered with Edge are not the same thing. Installed from its
 * MSIX, the registered launcher belongs to whatever build the Store last put there, and an update
 * can replace it without this checkout hearing a word about it - so the only honest way to report
 * the running host's version is to start the registered launcher the way Edge does and ask it.
 */

import { encodeMessage, readFirstMessage, REQUEST_KIND } from "./native-message.mjs";
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

/** Long enough for a cold Node behind an app execution alias, short enough to never feel stuck. */
const REPLY_TIMEOUT_MS = 5000;

function launcherFromManifest(manifestPath) {
  try {
    const { path } = JSON.parse(readFileSync(manifestPath, "utf8"));

    return typeof path === "string" ? path : "";
  } catch {
    return "";
  }
}

/** What Edge would run, read out of the registered manifest rather than recomputed from this tree. */
function registeredLauncher(manifestPath) {
  if (!manifestPath) {
    return { error: "nothing is registered with Edge" };
  }

  if (!existsSync(manifestPath)) {
    return { error: "the registered manifest is gone" };
  }

  const launcher = launcherFromManifest(manifestPath);
  if (!launcher) {
    return { error: "the registered manifest names no launcher" };
  }

  if (!existsSync(launcher)) {
    return { error: `the launcher it names is gone - ${launcher}` };
  }

  return { launcher };
}

/**
 * Edge runs a batch file host through the command processor, and Node refuses to spawn one any other
 * way, so `shell` is both faithful and the only option. The quotes around the path survive it
 * because Node wraps the whole command in a second pair for `cmd /s` to strip.
 */
function spawnHost(launcher) {
  return spawn(`"${launcher}"`, {
    shell: true,
    windowsHide: true,
    stdio: ["pipe", "pipe", "ignore"]
  });
}

function versionFrom(reply) {
  if (typeof reply?.version !== "string") {
    return { error: "the host answered nothing a version could be read out of" };
  }

  return { version: reply.version };
}

function failsToStart(child) {
  return new Promise(resolve => {
    child.once("error", error => resolve({ error: `the host would not start - ${error.message}` }));
  });
}

/** Unreferenced, so the timer that loses the race cannot hold the process open behind the answer. */
function staysSilent() {
  return new Promise(resolve => {
    setTimeout(
      () => resolve({ error: `the host did not answer within ${REPLY_TIMEOUT_MS}ms` }),
      REPLY_TIMEOUT_MS
    ).unref();
  });
}

/**
 * The version the registered host reports, or why it could not be asked. Every way of hearing
 * nothing is one of those two, hearing nothing at all included: the wait is bounded.
 */
export async function askRegisteredHostVersion(registeredManifestPath) {
  const found = registeredLauncher(registeredManifestPath);
  if (found.error) {
    return found;
  }

  const child = spawnHost(found.launcher);
  // A host that died before reading still leaves a pipe behind, and writing to that pipe throws.
  child.stdin.on("error", () => {});
  child.stdin.end(encodeMessage({ kind: REQUEST_KIND.version }));

  const answer = await Promise.race([
    readFirstMessage(child.stdout).then(versionFrom),
    failsToStart(child),
    staysSilent()
  ]);

  child.kill();

  return answer;
}
