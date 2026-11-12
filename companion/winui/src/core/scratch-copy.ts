import { appDataDirectory } from "./identity.ts";
import { randomBytes } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync
} from "node:fs";
import path from "node:path";

const SCRATCH_FOLDER = "snapshot";

const LEASE_FILE_NAME = "reading";

const RANDOM_NAME_BYTES = 6;

function isAlive(processId: number) {
  try {
    process.kill(processId, 0);

    return true;
  } catch (error) {
    const isDenied = error instanceof Error && "code" in error && error.code === "EPERM";

    return isDenied;
  }
}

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

/** A lease naming a process that is gone is abandoned; a directory with no lease is being made right now */
function isAbandoned(directory: string) {
  const lease = path.join(directory, LEASE_FILE_NAME);
  if (!existsSync(lease)) {
    return false;
  }

  try {
    const owner = Number.parseInt(readFileSync(lease, "utf8"), 10);

    return !isAlive(owner);
  } catch {
    return false;
  }
}

function removeAbandonedCopies(root: string) {
  if (!existsSync(root)) {
    return;
  }

  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const directory = path.join(root, entry.name);
    const isEntryIsDirectoryAndIsAbandonedDirector = entry.isDirectory() && isAbandoned(directory);
    if (isEntryIsDirectoryAndIsAbandonedDirector) {
      tryRemove(directory);
    }
  }
}

/**
 * A leaf of its own under `<app data>\snapshot` for one read, so two hosts never read each other's
 * copy; whatever a killed read left behind is swept first. The lease file names the owning process
 */
export function createScratchCopy(directory = appDataDirectory()) {
  const root = path.join(directory, SCRATCH_FOLDER);
  removeAbandonedCopies(root);
  const scratchDirectory = path.join(root, randomBytes(RANDOM_NAME_BYTES).toString("hex"));
  mkdirSync(scratchDirectory, { recursive: true });
  writeFileSync(path.join(scratchDirectory, LEASE_FILE_NAME), String(process.pid), { flag: "wx" });

  return {
    directory: scratchDirectory,
    dispose() {
      tryRemove(scratchDirectory);
    }
  };
}
