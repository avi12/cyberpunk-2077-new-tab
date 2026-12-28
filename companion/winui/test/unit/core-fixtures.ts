import { existsSync, mkdirSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as sleep } from "node:timers/promises";

import { logFilePath } from "#src/core/log.ts";
import { createPresence } from "#src/core/presence.ts";

import { cleanUpLater, createTemporaryDirectory } from "./cleanup.ts";

const FILETIME_UNIX_OFFSET_MILLISECONDS = 11_644_473_600_000n;

const MICROSECONDS_PER_MILLISECOND = 1000n;

const WAIT_MILLISECONDS = 5000;

const POLL_MILLISECONDS = 20;

/** A time_stamp for a Unix time in milliseconds; above 2^53 for any date this century */
export function timeStampFor(unixMilliseconds: bigint) {
  return (unixMilliseconds + FILETIME_UNIX_OFFSET_MILLISECONDS) * MICROSECONDS_PER_MILLISECOND;
}

let counter = 0;

export function uniquePipeName() {
  counter++;

  return `\\\\.\\pipe\\cyber-journeys-test-${process.pid}-${Date.now()}-${counter}`;
}

/** A presence that lets go of its pipe, one of its own by default, once the current test is over */
export function createTestPresence(options: Parameters<typeof createPresence>[0] = {}) {
  const presence = createPresence({
    pipeName: uniquePipeName(),
    ...options
  });
  cleanUpLater(() => presence.release());

  return presence;
}

type JourneyRow = [timeStamp: bigint, journeysData: string];

/** A temp folder holding a fake Edge `User Data` and a fake app data directory */
export function createSandbox() {
  const root = createTemporaryDirectory("cyber-core-");
  const userData = path.join(root, "User Data");
  const appData = path.join(root, "Cyber Journeys");
  mkdirSync(userData);
  mkdirSync(appData);

  function profileFile(...segments: [profile: string, folder: string, file: string]) {
    const file = path.join(userData, ...segments);
    mkdirSync(path.dirname(file), { recursive: true });

    return file;
  }

  return {
    root,
    userData,
    appData,
    location: {
      userData,
      appDataDirectory: appData
    },
    log() {
      const file = logFilePath(appData);

      return existsSync(file) ? readFileSync(file, "utf8") : "";
    },
    /** Builds the tiny database Edge would have written, one row per entry */
    writeJourneys({
      profile = "Default",
      rows = [],
      hasOtherTable = false,
      modifiedSeconds
    }: {
      profile?: string;
      rows?: readonly JourneyRow[];
      hasOtherTable?: boolean;
      modifiedSeconds?: number;
    } = {}) {
      const file = profileFile(profile, "EdgeJourneys", "EdgeJourneys.db");
      const database = new DatabaseSync(file);
      database.exec("CREATE TABLE IF NOT EXISTS journeys_data (time_stamp INTEGER, journeys_data TEXT)");
      database.exec("CREATE TABLE IF NOT EXISTS other (value TEXT)");
      const insert = database.prepare("INSERT INTO journeys_data VALUES (?, ?)");
      for (const row of rows) {
        insert.run(...row);
      }

      if (hasOtherTable) {
        database.exec("INSERT INTO other VALUES ('x')");
      }

      database.close();

      if (modifiedSeconds) {
        utimesSync(file, modifiedSeconds, modifiedSeconds);
      }
    },
    writeTips({
      profile = "Default",
      text = "{}",
      modifiedSeconds
    }: {
      profile?: string;
      text?: string;
      modifiedSeconds?: number;
    } = {}) {
      const file = profileFile(profile, "Copilot Tips", "CopilotTipsCache.json");
      writeFileSync(file, text);

      if (modifiedSeconds) {
        utimesSync(file, modifiedSeconds, modifiedSeconds);
      }

      return file;
    }
  };
}

/** Polls until `isDone` holds; false when it never did */
export async function waitFor(isDone: () => boolean) {
  const deadline = Date.now() + WAIT_MILLISECONDS;
  while (Date.now() < deadline) {
    if (isDone()) {
      return true;
    }

    await sleep(POLL_MILLISECONDS);
  }

  return isDone();
}

/** The framed messages in `bytes`, decoded; throws when the bytes are not exactly whole frames */
export function decodeFrames(bytes: Buffer) {
  const messages: string[] = [];
  let offset = 0;
  while (offset < bytes.length) {
    const start = offset + Uint32Array.BYTES_PER_ELEMENT;
    offset = start + bytes.readUInt32LE(offset);
    const isCutShort = offset > bytes.length;
    if (isCutShort) {
      throw new Error("a frame was cut short");
    }

    messages.push(bytes.toString("utf8", start, offset));
  }

  return messages;
}
