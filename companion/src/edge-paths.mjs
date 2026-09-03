/**
 * Where Edge keeps the things this app cares about: the journeys it generates and the Copilot tips
 * it caches, both filed per profile, and the registry pointer it reads native messaging host
 * manifests from.
 *
 * Windows only. Edge's Linux build has no journeys generator, and the macOS build is not something
 * this app is built or tested against - it ships through the Microsoft Store.
 */

import { HOST_NAME, LOCAL_APP_DATA } from "./identity.mjs";
import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";

const WINDOWS = "win32";

export const IS_SUPPORTED_PLATFORM = process.platform === WINDOWS;

/**
 * The pointer Edge reads to find this app's host manifest. The package manifest names it too, to
 * exempt it from the write virtualization that would otherwise hide it from Edge, so it is exported
 * rather than kept where it is written.
 */
export const NATIVE_MESSAGING_KEY = [
  "HKCU",
  "Software",
  "Microsoft",
  "Edge",
  "NativeMessagingHosts",
  HOST_NAME
].join("\\");

/** Edge's user-data root, the directory holding one folder per browser profile. */
function edgeUserDataDir() {
  return join(LOCAL_APP_DATA, "Microsoft", "Edge", "User Data");
}

export function journeysDbPath(profile) {
  return join(edgeUserDataDir(), profile, "EdgeJourneys", "EdgeJourneys.db");
}

/** Edge writes the tips response it fetched to this file verbatim, unencrypted. */
export function copilotTipsPath(profile) {
  return join(edgeUserDataDir(), profile, "Copilot Tips", "CopilotTipsCache.json");
}

const PROFILE_DIR_PATTERN = /^(Default|Profile \d+)$/;

/** Every profile holding the named file, most recently written first. */
function profilesWith(fileForProfile) {
  const root = edgeUserDataDir();
  if (!existsSync(root)) {
    return [];
  }

  return readdirSync(root, { withFileTypes: true })
    .filter(entry => entry.isDirectory() && PROFILE_DIR_PATTERN.test(entry.name))
    .map(entry => ({
      profile: entry.name,
      filePath: fileForProfile(entry.name)
    }))
    .filter(({ filePath }) => existsSync(filePath))
    .map(candidate => ({
      ...candidate,
      modifiedMs: statSync(candidate.filePath).mtimeMs
    }))
    .sort((first, second) => second.modifiedMs - first.modifiedMs);
}

/**
 * An extension cannot tell which Edge profile it is running under, so with no profile named the most
 * recently written file wins - the profile Edge refreshed last is the one the user is browsing in.
 */
export function resolveProfile({ profile, fileForProfile }) {
  if (!profile) {
    return profilesWith(fileForProfile)[0] ?? null;
  }

  const filePath = fileForProfile(profile);

  return existsSync(filePath) ? {
    profile,
    filePath
  } : null;
}
