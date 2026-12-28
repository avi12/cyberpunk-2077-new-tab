import { existsSync, readFileSync } from "node:fs";

import { journeysDatabasePath, localStatePath, profileDirectoriesWith, userDataDirectory } from "./edge-paths.ts";
import { describeError } from "./errors.ts";
import { appDataDirectory } from "./identity.ts";
import { writeLog } from "./log.ts";
import { isTrueMember, objectMember, readRootObject, textMember } from "./raw-json.ts";
import type { RawMembers } from "./raw-json.ts";

export { isChoosable } from "./edge-profile.ts";

function isBlank(text: string | undefined) {
  return text === undefined || text.trim().length === 0;
}

function nameOf(profile: RawMembers) {
  const name = textMember({
    members: profile,
    name: "name"
  });
  if (
    !isTrueMember({
      members: profile,
      name: "is_using_default_name"
    })
  ) {
    return name;
  }

  const accountName = textMember({
    members: profile,
    name: "edge_account_first_name"
  });

  return isBlank(accountName) ? name : accountName;
}

function readNames({ userData, directory }: { userData: string; directory: string }) {
  const names = new Map<string, string>();
  try {
    const file = localStatePath(userData);
    if (!existsSync(file)) {
      return names;
    }

    const root = readRootObject(readFileSync(file, "utf8"));
    const cache = objectMember({
      members: objectMember({
        members: root,
        name: "profile"
      }),
      name: "info_cache"
    });
    for (const [profileDirectory, raw] of cache) {
      const name = nameOf(readRootObject(raw));
      const isNameIsnotMissingAndIsBlank = name !== undefined && !isBlank(name);
      if (isNameIsnotMissingAndIsBlank) {
        names.set(profileDirectory, name);
      }
    }
  } catch (error) {
    const message = describeError(error);
    writeLog({
      message: `profiles: names could not be read - ${message}`,
      directory
    });
  }

  return names;
}

/** The profiles that have a journeys database, with the name Edge shows for each (else the directory) */
export function profilesWithJourneys({
  userData = userDataDirectory(),
  appDataDirectory: directory = appDataDirectory()
}: {
  userData?: string;
  appDataDirectory?: string;
} = {}) {
  const names = readNames({
    userData,
    directory
  });
  const directories = profileDirectoriesWith({
    fileFor: profile =>
      journeysDatabasePath({
        profile,
        userData
      }),
    userData
  });

  return directories.map(profile => ({
    directory: profile,
    name: names.get(profile) ?? profile
  }));
}
