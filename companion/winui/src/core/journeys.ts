import { copyFileSync, existsSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { resolveJourneysProfile } from "./edge-paths.ts";
import type { ProfileLocation } from "./edge-paths.ts";
import { appDataDirectory } from "./identity.ts";
import { writeLog } from "./log.ts";
import { Answer } from "./payload.ts";
import { rawArrayMember, readRootObject } from "./raw-json.ts";
import { createScratchCopy } from "./scratch-copy.ts";

/** Edge stores the snapshot time as a Windows filetime; this is its offset from the Unix epoch */
const FILETIME_UNIX_OFFSET_MILLISECONDS = 11_644_473_600_000n;

/** What the watch reads as "cannot tell" */
export const NO_SNAPSHOT_TIME = 0n;

const MICROSECONDS_PER_MILLISECOND = 1000n;

const MINIMUM_UNIX_MILLISECONDS = -62_135_596_800_000n;

const MAXIMUM_UNIX_MILLISECONDS = 253_402_300_799_999n;

const DATABASE_FILE_SUFFIXES = ["", "-wal", "-shm"];

const NEWEST_SNAPSHOT_QUERY = "SELECT time_stamp, journeys_data FROM journeys_data ORDER BY time_stamp DESC LIMIT 1";

interface NewestRow {
  timeStamp: bigint;
  data: string;
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

function textOf(value: unknown) {
  const isTypeofValueIsString = typeof value === "string";
  if (isTypeofValueIsString) {
    return value;
  }

  return value instanceof Uint8Array ? Buffer.from(value).toString("utf8") : "";
}

function queryNewest({ databasePath, isReadOnly }: { databasePath: string; isReadOnly: boolean }) {
  let database: DatabaseSync;
  try {
    database = new DatabaseSync(databasePath, { readOnly: isReadOnly });
  } catch (error) {
    return {
      isOk: false as const,
      error: `could not open ${databasePath} - ${errorMessage(error)}`
    };
  }

  try {
    const statement = database.prepare(NEWEST_SNAPSHOT_QUERY);
    statement.setReadBigInts(true);
    const row = statement.get();
    const isRowIsMissing2 = row === undefined;
    if (isRowIsMissing2) {
      return {
        isOk: true as const,
        row: undefined
      };
    }

    const timeStamp = row["time_stamp"];

    return {
      isOk: true as const,
      row: {
        timeStamp: typeof timeStamp === "bigint" ? timeStamp : NO_SNAPSHOT_TIME,
        data: textOf(row["journeys_data"])
      }
    };
  } catch (error) {
    return {
      isOk: false as const,
      error: errorMessage(error)
    };
  } finally {
    database.close();
  }
}

/** The same shape `Date.prototype.toISOString` gives, which is what the extension parses */
function isoTime(milliseconds: bigint) {
  const isInRange = milliseconds >= MINIMUM_UNIX_MILLISECONDS && milliseconds <= MAXIMUM_UNIX_MILLISECONDS;
  if (!isInRange) {
    throw new Error(`the snapshot time ${milliseconds} is out of range`);
  }

  return new Date(Number(milliseconds)).toISOString();
}

/** Parsing is not reading: a malformed snapshot is refused as it is, and copying the file would not help */
function interpret(row: NewestRow | undefined) {
  const isRowIsMissing = row === undefined;
  if (isRowIsMissing) {
    return {
      snapshot: undefined,
      error: ""
    };
  }

  try {
    const milliseconds = row.timeStamp / MICROSECONDS_PER_MILLISECOND - FILETIME_UNIX_OFFSET_MILLISECONDS;
    const stored = readRootObject(row.data);

    return {
      snapshot: {
        journeys: rawArrayMember({
          members: stored,
          name: "journeys"
        }),
        snapshotTime: isoTime(milliseconds)
      },
      error: ""
    };
  } catch (error) {
    return {
      snapshot: undefined,
      error: errorMessage(error)
    };
  }
}

/** The copy keeps the original's name, because SQLite finds the write-ahead log by deriving it from that */
function copyDatabase({ databasePath, temporaryDirectory }: { databasePath: string; temporaryDirectory: string }) {
  const copyPath = path.join(temporaryDirectory, path.basename(databasePath));
  for (const suffix of DATABASE_FILE_SUFFIXES) {
    if (existsSync(databasePath + suffix)) {
      copyFileSync(databasePath + suffix, copyPath + suffix);
    }
  }

  return copyPath;
}

function readCopy({ databasePath, directory }: { databasePath: string; directory: string }) {
  try {
    const scratch = createScratchCopy(directory);
    try {
      const copyPath = copyDatabase({
        databasePath,
        temporaryDirectory: scratch.directory
      });
      const queried = queryNewest({
        databasePath: copyPath,
        isReadOnly: false
      });

      return queried.isOk
        ? interpret(queried.row)
        : {
            snapshot: undefined,
            error: queried.error
          };
    } finally {
      scratch.dispose();
    }
  } catch (error) {
    return {
      snapshot: undefined,
      error: errorMessage(error)
    };
  }
}

/** The live file read-only first; a copy only when it will not open or read */
function readNewestSnapshot({ databasePath, directory }: { databasePath: string; directory: string }) {
  const live = queryNewest({
    databasePath,
    isReadOnly: true
  });
  if (live.isOk) {
    return interpret(live.row);
  }

  writeLog(`journeys: the live database would not open, reading a copy - ${live.error}`, { directory });

  return readCopy({
    databasePath,
    directory
  });
}

/** Always answers; a refusal is a result, not an exception */
// eslint-disable-next-line no-restricted-syntax -- the signature is fixed by docs/parity-plan.md
export function readJourneys(profile: string, location: ProfileLocation = {}) {
  const directory = location.appDataDirectory ?? appDataDirectory();
  const candidate = resolveJourneysProfile({
    profile,
    location
  });
  const isCandidateIsMissing2 = candidate === undefined;
  if (isCandidateIsMissing2) {
    return Answer.nothingToRead("No Edge profile on this machine has generated any journeys yet");
  }

  const { snapshot, error } = readNewestSnapshot({
    databasePath: candidate.path,
    directory
  });
  const isErrorLengthAbove0 = error.length > 0;
  if (isErrorLengthAbove0) {
    writeLog(`journeys: could not be read - ${error}`, { directory });

    return Answer.refusal(`Edge's journeys database could not be read - ${error}`);
  }

  return Answer.success()
    .addText({
      name: "profile",
      value: candidate.profile
    })
    .addRaw({
      name: "journeys",
      rawJson: snapshot?.journeys ?? "[]"
    })
    .addText({
      name: "snapshotTime",
      value: snapshot?.snapshotTime ?? null
    });
}

/**
 * The raw time_stamp of the newest snapshot and nothing else, from the live file only; 0n for every
 * way of not being able to tell. The watch compares it to learn whether Edge wrote a journey
 */
// eslint-disable-next-line no-restricted-syntax -- the signature is fixed by docs/parity-plan.md
export function newestSnapshotTime(profile: string, location: ProfileLocation = {}) {
  const candidate = resolveJourneysProfile({
    profile,
    location
  });
  const isCandidateIsMissing = candidate === undefined;
  if (isCandidateIsMissing) {
    return NO_SNAPSHOT_TIME;
  }

  const queried = queryNewest({
    databasePath: candidate.path,
    isReadOnly: true
  });

  return queried.isOk ? (queried.row?.timeStamp ?? NO_SNAPSHOT_TIME) : NO_SNAPSHOT_TIME;
}
