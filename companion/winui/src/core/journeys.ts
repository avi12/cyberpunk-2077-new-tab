import { copyFileSync, existsSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { resolveJourneysProfile } from "./edge-paths.ts";
import type { ProfileLocation } from "./edge-paths.ts";
import { describeError } from "./errors.ts";
import { appDataDirectory } from "./identity.ts";
import { writeLog } from "./log.ts";
import { Answer } from "./payload.ts";
import { rawArrayMember, readRootObject } from "./raw-json.ts";
import { createScratchCopy } from "./scratch-copy.ts";
import { CompanionRequest } from "./shared.ts";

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

function textOf(value: unknown) {
  if (typeof value === "string") {
    return value;
  }

  return value instanceof Uint8Array ? Buffer.from(value).toString("utf8") : "";
}

function openDatabase({ databasePath, isReadOnly }: { databasePath: string; isReadOnly: boolean }) {
  try {
    return new DatabaseSync(databasePath, { readOnly: isReadOnly });
  } catch (error) {
    throw new Error(`could not open ${databasePath} - ${describeError(error)}`, { cause: error });
  }
}

/** The newest snapshot, or undefined for a database without one; throws when the file will not open or read */
function queryNewest(options: { databasePath: string; isReadOnly: boolean }) {
  const database = openDatabase(options);
  try {
    const statement = database.prepare(NEWEST_SNAPSHOT_QUERY);
    statement.setReadBigInts(true);
    const row = statement.get();
    if (!row) {
      return undefined;
    }

    const timeStamp = row["time_stamp"];

    return {
      timeStamp: typeof timeStamp === "bigint" ? timeStamp : NO_SNAPSHOT_TIME,
      data: textOf(row["journeys_data"])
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

function interpret(row: NewestRow | undefined) {
  if (!row) {
    return {
      journeys: "[]",
      snapshotTime: null
    };
  }

  return {
    journeys: rawArrayMember({
      members: readRootObject(row.data),
      name: "journeys"
    }),
    snapshotTime: isoTime(row.timeStamp / MICROSECONDS_PER_MILLISECOND - FILETIME_UNIX_OFFSET_MILLISECONDS)
  };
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

function queryCopy({ databasePath, directory }: { databasePath: string; directory: string }) {
  const scratch = createScratchCopy(directory);
  try {
    return queryNewest({
      databasePath: copyDatabase({
        databasePath,
        temporaryDirectory: scratch.directory
      }),
      isReadOnly: false
    });
  } finally {
    scratch.dispose();
  }
}

/** The live file read-only first; a copy only when it will not open or read */
function queryLiveOrCopy({ databasePath, directory }: { databasePath: string; directory: string }) {
  try {
    return queryNewest({
      databasePath,
      isReadOnly: true
    });
  } catch (error) {
    writeLog({
      message: `journeys: the live database would not open, reading a copy - ${describeError(error)}`,
      directory
    });
  }

  return queryCopy({
    databasePath,
    directory
  });
}

/** Always answers; a refusal is a result, not an exception */
export function readJourneys({ profile, location = {} }: { profile: string; location?: ProfileLocation }) {
  const directory = location.appDataDirectory ?? appDataDirectory();
  const candidate = resolveJourneysProfile({
    profile,
    location
  });
  if (!candidate) {
    return Answer.nothingToRead("No Edge profile on this machine has generated any journeys yet");
  }

  try {
    // Parsing is not reading: a malformed snapshot is refused as it is, and copying the file would not help
    const { journeys, snapshotTime } = interpret(
      queryLiveOrCopy({
        databasePath: candidate.path,
        directory
      })
    );

    return Answer.success()
      .addText({
        name: "profile",
        value: candidate.profile
      })
      .addRaw({
        name: CompanionRequest.JOURNEYS,
        rawJson: journeys
      })
      .addText({
        name: "snapshotTime",
        value: snapshotTime
      });
  } catch (error) {
    const message = describeError(error);
    writeLog({
      message: `journeys: could not be read - ${message}`,
      directory
    });

    return Answer.refusal(`Edge's journeys database could not be read - ${message}`);
  }
}

/**
 * The raw time_stamp of the newest snapshot and nothing else, from the live file only; 0n for every
 * way of not being able to tell. The watch compares it to learn whether Edge wrote a journey
 */
export function newestSnapshotTime({ profile, location = {} }: { profile: string; location?: ProfileLocation }) {
  const candidate = resolveJourneysProfile({
    profile,
    location
  });
  if (!candidate) {
    return NO_SNAPSHOT_TIME;
  }

  try {
    const newest = queryNewest({
      databasePath: candidate.path,
      isReadOnly: true
    });

    return newest?.timeStamp ?? NO_SNAPSHOT_TIME;
  } catch {
    return NO_SNAPSHOT_TIME;
  }
}
