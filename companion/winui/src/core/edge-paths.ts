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

/** What a read or a watch is about: a profile directory, or "" for the reader's choice or the newest */
export interface ProfileRequest {
  profile: string;
  location?: ProfileLocation;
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

/** A tie keeps the first listed, since the sort is stable */
function newestProfileWith({ fileFor, userData }: { fileFor: (profile: string) => string; userData: string }) {
  const candidates = profileDirectoriesWith({
    fileFor,
    userData
  }).map(profile => ({
    profile,
    path: fileFor(profile),
    writtenAt: statSync(fileFor(profile), { bigint: true }).mtimeNs
  }));
  const [newest] = candidates.toSorted((first, second) => Number(second.writtenAt - first.writtenAt));

  return (
    newest && {
      profile: newest.profile,
      path: newest.path,
      candidatePaths: candidates.map(candidate => candidate.path)
    }
  );
}

/**
 * The requested profile, else the reader's choice, if its file exists; otherwise the profile whose
 * file was written last. `candidatePaths` is every file that decided it: a write to any of them can
 * change the answer
 */
function resolveProfile({
  profile: requested,
  location = {},
  pathFor
}: ProfileRequest & {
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
        path: fileFor(profile),
        candidatePaths: [fileFor(profile)]
      }
    : newestProfileWith({
        fileFor,
        userData
      });
}

/** The profile a journeys read or watch is about, and its database file */
export function resolveJourneysProfile(request: ProfileRequest) {
  return resolveProfile({
    ...request,
    pathFor: journeysDatabasePath
  });
}

/** The profile a tips read or watch is about, and its cache file */
export function resolveTipsProfile(request: ProfileRequest) {
  return resolveProfile({
    ...request,
    pathFor: copilotTipsPath
  });
}
