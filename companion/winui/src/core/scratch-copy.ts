import { randomBytes } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { isProcessAlive, processIdFrom } from "./errors.ts";

const SCRATCH_FOLDER = "snapshot";

const LEASE_FILE_NAME = "reading";

const RANDOM_NAME_BYTES = 6;

function tryRemove(directory: string) {
  try {
    rmSync(directory, {
      recursive: true,
      force: true
    });
  } catch {
    // A directory that outlives its read costs a few kilobytes; a throw here costs the answer
  }
}

/** A lease naming a process that is gone is abandoned; a directory with no lease, or an empty one, is being made right now */
function isAbandoned(directory: string) {
  try {
    const owner = processIdFrom(readFileSync(path.join(directory, LEASE_FILE_NAME), "utf8"));

    return owner !== undefined && !isProcessAlive(owner);
  } catch {
    return false;
  }
}

/**
 * A leaf of its own under `<app data>\snapshot` for one copy, so two processes never touch each other's
 * copy; whatever a killed one left behind is swept first. The lease file names the owning process
 */
export function createScratchCopy(appDataDirectory: string) {
  const root = path.join(appDataDirectory, SCRATCH_FOLDER);
  mkdirSync(root, { recursive: true });
  for (const name of readdirSync(root)) {
    const leftover = path.join(root, name);
    if (isAbandoned(leftover)) {
      tryRemove(leftover);
    }
  }

  const directory = path.join(root, randomBytes(RANDOM_NAME_BYTES).toString("hex"));
  mkdirSync(directory);
  writeFileSync(path.join(directory, LEASE_FILE_NAME), String(process.pid), { flag: "wx" });

  return {
    directory,
    dispose: () => tryRemove(directory)
  };
}
