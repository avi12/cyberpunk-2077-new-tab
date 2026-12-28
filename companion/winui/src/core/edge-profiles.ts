import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import {
  journeysDatabasePath,
  LOCAL_STATE_FILE_NAME,
  profileDirectoriesWith,
  userDataDirectory
} from "./edge-paths.ts";
import { describeError } from "./errors.ts";
import { appDataDirectory } from "./identity.ts";
import { writeLog } from "./log.ts";
import { isTrueMember, objectMember, readRootObject, textMember } from "./raw-json.ts";
import type { RawMembers } from "./raw-json.ts";

export { isChoosable } from "./edge-profile.ts";

function nameOf(profile: RawMembers) {
  const name = textMember({
    members: profile,
    name: "name"
  });
  const isDefaultName = isTrueMember({
    members: profile,
    name: "is_using_default_name"
  });
  const accountName = isDefaultName
    ? textMember({
        members: profile,
        name: "edge_account_first_name"
      })
    : undefined;

  return accountName?.trim() ? accountName : name;
}

function readNames({ userData, directory }: { userData: string; directory: string }) {
  const names = new Map<string, string>();
  try {
    const file = path.join(userData, LOCAL_STATE_FILE_NAME);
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
      if (name?.trim()) {
        names.set(profileDirectory, name);
      }
    }
  } catch (error) {
    writeLog({
      message: `profiles: names could not be read - ${describeError(error)}`,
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
