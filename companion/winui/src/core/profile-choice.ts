import { isChoosable } from "./edge-profile.ts";
import type { EdgeProfile } from "./edge-profile.ts";
import { appDataDirectory } from "./identity.ts";
import { writeLog } from "./log.ts";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync
} from "node:fs";
import path from "node:path";

/** The file in the app data directory that holds the profile the reader picked in the tray */
export const PROFILE_CHOICE_FILE_NAME = "profile";

function choiceFile(directory: string) {
  return path.join(directory, PROFILE_CHOICE_FILE_NAME);
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

/** The chosen profile directory, or "" for none or on any failure */
export function readProfileChoice(directory = appDataDirectory()) {
  try {
    const file = choiceFile(directory);

    return existsSync(file) ? readFileSync(file, "utf8").trim() : "";
  } catch (error) {
    writeLog(`profile choice: could not be read - ${errorMessage(error)}`, { directory });

    return "";
  }
}

// eslint-disable-next-line no-restricted-syntax -- the signature is fixed by docs/parity-plan.md
export function writeProfileChoice(profile: string, directory = appDataDirectory()) {
  try {
    mkdirSync(directory, { recursive: true });
    writeFileSync(choiceFile(directory), profile, "utf8");
    writeLog(`profile choice: ${profile}`, { directory });
  } catch (error) {
    writeLog(`profile choice: could not be written - ${errorMessage(error)}`, { directory });
  }
}

export function clearProfileChoice(directory = appDataDirectory()) {
  try {
    const file = choiceFile(directory);
    if (existsSync(file)) {
      rmSync(file);
      writeLog("profile choice: cleared - reading whichever profile Edge wrote to last", { directory });
    }
  } catch (error) {
    writeLog(`profile choice: could not be cleared - ${errorMessage(error)}`, { directory });
  }
}

/** The stored choice if it still holds, else "" and the stale choice is cleared */
// eslint-disable-next-line no-restricted-syntax -- the signature is fixed by docs/parity-plan.md
export function settleProfileChoice(profiles: readonly EdgeProfile[], directory = appDataDirectory()) {
  const chosen = readProfileChoice(directory);
  const isChosenLengthIs0 = chosen.length === 0;
  if (isChosenLengthIs0) {
    return "";
  }

  const isStillOffered = isChoosable(profiles) && profiles.some(profile => profile.directory === chosen);
  if (!isStillOffered) {
    clearProfileChoice(directory);

    return "";
  }

  return chosen;
}
