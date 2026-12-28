import { readdirSync, statSync } from "node:fs";
import path from "node:path";

import { localAppData } from "./identity.ts";
import { readProfileChoice } from "./profile-choice.ts";

export const JOURNEYS_DATABASE_FILE_NAME = "EdgeJourneys.db";

export const COPILOT_TIPS_FILE_NAME = "CopilotTipsCache.json";

export const LOCAL_STATE_FILE_NAME = "Local State";

const DEFAULT_PROFILE_DIRECTORY = "Default";

const NUMBERED_PROFILE_PATTERN = /^Profile [0-9]+$/;

/** Where Edge's files and this app's own are, so a test points them at temp folders */
export interface ProfileLocation {
  userData?: string;
  appDataDirectory?: string;
  choice?: () => string;
}

export function userDataDirectory() {
  return path.join(localAppData(), "Microsoft", "Edge", "User Data");
}

export function journeysDatabasePath({ profile, userData }: { profile: string; userData: string }) {
  return path.join(userData, profile, "EdgeJourneys", JOURNEYS_DATABASE_FILE_NAME);
}

function copilotTipsPath({ profile, userData }: { profile: string; userData: string }) {
  return path.join(userData, profile, "Copilot Tips", COPILOT_TIPS_FILE_NAME);
}

function isFile(file: string) {
  return statSync(file, { throwIfNoEntry: false })?.isFile() === true;
}

export function isDirectory(directory: string) {
  return statSync(directory, { throwIfNoEntry: false })?.isDirectory() === true;
}

/** `Default` and `Profile <digits>` only */
export function isProfileDirectory(name: string) {
  return name === DEFAULT_PROFILE_DIRECTORY || NUMBERED_PROFILE_PATTERN.test(name);
}

/** The profile directories whose file exists, in the order the file system lists them */
export function profileDirectoriesWith({
  fileFor,
  userData
}: {
  fileFor: (profile: string) => string;
  userData: string;
}) {
  if (!isDirectory(userData)) {
    return [];
  }

  return readdirSync(userData, { withFileTypes: true })
    .filter(entry => entry.isDirectory() && isProfileDirectory(entry.name) && isFile(fileFor(entry.name)))
    .map(entry => entry.name);
}

interface ProfileFile {
  profile: string;
  path: string;
  writtenAt: bigint;
}

function newestProfileWith(options: { fileFor: (profile: string) => string; userData: string }) {
  let newest: ProfileFile | undefined;
  for (const profile of profileDirectoriesWith(options)) {
    const file = options.fileFor(profile);
    const writtenAt = statSync(file, { bigint: true }).mtimeNs;
    const isNewer = newest === undefined || writtenAt > newest.writtenAt;
    if (isNewer) {
      newest = {
        profile,
        path: file,
        writtenAt
      };
    }
  }

  return newest;
}

/**
 * The requested profile, else the reader's choice, if its file exists; otherwise the profile whose
 * file was written last (a tie keeps the first listed)
 */
function resolveProfile({
  profile: requested,
  location,
  pathFor
}: {
  profile: string;
  location: ProfileLocation;
  pathFor: (options: { profile: string; userData: string }) => string;
}) {
  const userData = location.userData ?? userDataDirectory();

  function fileFor(profile: string) {
    return pathFor({
      profile,
      userData
    });
  }

  const profile = requested || (location.choice?.() ?? readProfileChoice(location.appDataDirectory));
  const isReadable = profile.length > 0 && isFile(fileFor(profile));

  return isReadable
    ? {
        profile,
        path: fileFor(profile)
      }
    : newestProfileWith({
        fileFor,
        userData
      });
}

/** The profile a journeys read or watch is about, and its database file */
export function resolveJourneysProfile(options: { profile: string; location: ProfileLocation }) {
  return resolveProfile({
    ...options,
    pathFor: journeysDatabasePath
  });
}

/** The profile a tips read or watch is about, and its cache file */
export function resolveTipsProfile(options: { profile: string; location: ProfileLocation }) {
  return resolveProfile({
    ...options,
    pathFor: copilotTipsPath
  });
}
