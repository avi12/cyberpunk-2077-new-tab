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

interface ProfileFile {
  profile: string;
  path: string;
}

export function userDataDirectory(env: NodeJS.ProcessEnv = process.env) {
  return path.join(localAppData(env), "Microsoft", "Edge", "User Data");
}

export function journeysDatabasePath({
  profile,
  userData = userDataDirectory()
}: {
  profile: string;
  userData?: string;
}) {
  return path.join(userData, profile, "EdgeJourneys", JOURNEYS_DATABASE_FILE_NAME);
}

function copilotTipsPath({ profile, userData = userDataDirectory() }: { profile: string; userData?: string }) {
  return path.join(userData, profile, "Copilot Tips", COPILOT_TIPS_FILE_NAME);
}

export function localStatePath(userData = userDataDirectory()) {
  return path.join(userData, LOCAL_STATE_FILE_NAME);
}

/** The choice the location names, else the one stored in its app data directory */
function choiceOf(location: ProfileLocation) {
  return location.choice ?? (() => readProfileChoice(location.appDataDirectory));
}

function isFile(file: string) {
  return statSync(file, { throwIfNoEntry: false })?.isFile() === true;
}

/** `Default` and `Profile <digits>` only */
export function isProfileDirectory(name: string) {
  return name === DEFAULT_PROFILE_DIRECTORY || NUMBERED_PROFILE_PATTERN.test(name);
}

/** The profile directories whose file exists, in the order the file system lists them */
export function profileDirectoriesWith({
  fileFor,
  userData = userDataDirectory()
}: {
  fileFor: (profile: string) => string;
  userData?: string;
}) {
  if (!existsDirectory(userData)) {
    return [];
  }

  const entries = readdirSync(userData, {
    withFileTypes: true,
    encoding: "utf8"
  }).filter(entry => entry.isDirectory());

  return entries.map(entry => entry.name).filter(profile => isProfileDirectory(profile) && isFile(fileFor(profile)));
}

function newestProfileWith({ fileFor, userData }: { fileFor: (profile: string) => string; userData: string }) {
  let newest: ProfileFile | undefined;
  let newestWrittenAt: bigint | undefined;
  for (const profile of profileDirectoriesWith({
    fileFor,
    userData
  })) {
    const file = fileFor(profile);
    const writtenAt = statSync(file, { bigint: true }).mtimeNs;
    const isNewer = newestWrittenAt === undefined || writtenAt > newestWrittenAt;
    if (!isNewer) {
      continue;
    }

    newestWrittenAt = writtenAt;
    newest = {
      profile,
      path: file
    };
  }

  return newest;
}

function existsDirectory(directory: string) {
  return statSync(directory, { throwIfNoEntry: false })?.isDirectory() === true;
}

/**
 * The requested profile, else the reader's choice, if its file exists; otherwise the profile whose
 * file was written last (a tie keeps the first listed)
 */
function resolveProfile({
  requested,
  fileFor,
  userData = userDataDirectory(),
  choice = () => readProfileChoice()
}: {
  requested: string;
  fileFor: (profile: string) => string;
  userData?: string;
  choice?: () => string;
}) {
  const named = requested.length > 0 ? requested : choice();
  const isNamedLengthIs0 = named.length === 0;
  if (isNamedLengthIs0) {
    return newestProfileWith({
      fileFor,
      userData
    });
  }

  const file = fileFor(named);

  return isFile(file)
    ? {
        profile: named,
        path: file
      }
    : newestProfileWith({
        fileFor,
        userData
      });
}

function resolveIn({
  profile,
  location,
  pathFor
}: {
  profile: string;
  location: ProfileLocation;
  pathFor: (options: { profile: string; userData: string }) => string;
}) {
  const userData = location.userData ?? userDataDirectory();

  return resolveProfile({
    requested: profile,
    fileFor: name =>
      pathFor({
        profile: name,
        userData
      }),
    userData,
    choice: choiceOf(location)
  });
}

/** The profile a journeys read or watch is about, and its database file */
export function resolveJourneysProfile({ profile, location = {} }: { profile: string; location?: ProfileLocation }) {
  return resolveIn({
    profile,
    location,
    pathFor: journeysDatabasePath
  });
}

/** The profile a tips read or watch is about, and its cache file */
export function resolveTipsProfile({ profile, location = {} }: { profile: string; location?: ProfileLocation }) {
  return resolveIn({
    profile,
    location,
    pathFor: copilotTipsPath
  });
}
