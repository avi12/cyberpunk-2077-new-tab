import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  utimesSync,
  writeFileSync
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const FILETIME_UNIX_OFFSET_MILLISECONDS = 11_644_473_600_000n;

const MICROSECONDS_PER_MILLISECOND = 1000n;

/** A time_stamp for a Unix time in milliseconds; above 2^53 for any date this century */
export function timeStampFor(unixMilliseconds: bigint) {
  return (unixMilliseconds + FILETIME_UNIX_OFFSET_MILLISECONDS) * MICROSECONDS_PER_MILLISECOND;
}

let counter = 0;

export function uniquePipeName() {
  counter++;

  return `\\\\.\\pipe\\cyber-journeys-test-${process.pid}-${Date.now()}-${counter}`;
}

/** A temp folder holding a fake Edge `User Data` and a fake app data directory, removed by `dispose` */
export function createSandbox() {
  const root = mkdtempSync(path.join(tmpdir(), "cyber-core-"));
  const userData = path.join(root, "User Data");
  const appData = path.join(root, "Cyber Journeys");
  mkdirSync(userData, { recursive: true });
  mkdirSync(appData, { recursive: true });

  return {
    root,
    userData,
    appData,
    location: {
      userData,
      appDataDirectory: appData
    },
    dispose() {
      rmSync(root, {
        recursive: true,
        force: true
      });
    }
  };
}

export interface JourneyRow {
  timeStamp: bigint;
  journeysData: string;
}

/** Builds the tiny database Edge would have written, one row per entry */
export function writeJourneysDatabase({ userData, profile, rows, hasOtherTable = false }: {
  userData: string;
  profile: string;
  rows: readonly JourneyRow[];
  hasOtherTable?: boolean;
}) {
  const directory = path.join(userData, profile, "EdgeJourneys");
  mkdirSync(directory, { recursive: true });
  const file = path.join(directory, "EdgeJourneys.db");
  const database = new DatabaseSync(file);
  database.exec("CREATE TABLE IF NOT EXISTS journeys_data (time_stamp INTEGER, journeys_data TEXT)");
  database.exec("CREATE TABLE IF NOT EXISTS other (value TEXT)");
  const insert = database.prepare("INSERT INTO journeys_data VALUES (?, ?)");
  for (const row of rows) {
    insert.run(row.timeStamp, row.journeysData);
  }

  if (hasOtherTable) {
    database.exec("INSERT INTO other VALUES ('x')");
  }

  database.close();

  return file;
}

export function writeTipsCache({ userData, profile, text }: {
  userData: string;
  profile: string;
  text: string;
}) {
  const directory = path.join(userData, profile, "Copilot Tips");
  mkdirSync(directory, { recursive: true });
  const file = path.join(directory, "CopilotTipsCache.json");
  writeFileSync(file, text);

  return file;
}

export function setModifiedTime({ file, seconds }: {
  file: string;
  seconds: number;
}) {
  utimesSync(file, seconds, seconds);
}

export function sleep(milliseconds: number) {
  return new Promise<void>(resolve => {
    setTimeout(resolve, milliseconds);
  });
}

/** Polls until `isDone` holds, or fails the test's wait after `timeoutMilliseconds` */
export async function waitFor({ isDone, timeoutMilliseconds = 5000 }: {
  isDone: () => boolean;
  timeoutMilliseconds?: number;
}) {
  const deadline = Date.now() + timeoutMilliseconds;
  while (Date.now() < deadline) {
    if (isDone()) {
      return true;
    }

    await sleep(20);
  }

  return isDone();
}

/** The framed messages in `bytes`, decoded; throws when the bytes are not exactly whole frames */
export function decodeFrames(bytes: Buffer) {
  const messages: string[] = [];
  let offset = 0;
  while (offset < bytes.length) {
    const length = bytes.readUInt32LE(offset);
    const end = offset + 4 + length;
    const isEndAboveBytesLength = end > bytes.length;
    if (isEndAboveBytesLength) {
      throw new Error("a frame was cut short");
    }

    messages.push(bytes.subarray(offset + 4, end).toString("utf8"));
    offset = end;
  }

  return messages;
}
