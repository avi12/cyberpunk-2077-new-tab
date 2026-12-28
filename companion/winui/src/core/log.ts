import { appendFileSync, mkdirSync, renameSync, rmSync, statSync } from "node:fs";
import path from "node:path";

import { appDataDirectory } from "./identity.ts";

const LOG_FILE_NAME = "companion.log";

const BYTES_PER_KIBIBYTE = 1024;

const MAXIMUM_LOG_KIBIBYTES = 256;

const MAXIMUM_LOG_BYTES = MAXIMUM_LOG_KIBIBYTES * BYTES_PER_KIBIBYTE;

/** Swedish writes a date and time as `yyyy-MM-dd HH:mm:ss` */
const TIMESTAMP_LOCALE = "sv";

export function logFilePath(directory = appDataDirectory()) {
  return path.join(directory, LOG_FILE_NAME);
}

function rotateWhenFull(file: string) {
  const { size = 0 } = statSync(file, { throwIfNoEntry: false }) ?? {};
  const isFull = size >= MAXIMUM_LOG_BYTES;
  if (isFull) {
    rmSync(`${file}.1`, { force: true });
    renameSync(file, `${file}.1`);
  }
}

/** Appends `yyyy-MM-dd HH:mm:ss  message` in local time; rotates at 256 KiB to `.log.1`; never throws */
export function writeLog({
  message,
  directory = appDataDirectory(),
  now = () => new Date()
}: {
  message: string;
  directory?: string | undefined;
  now?: () => Date;
}) {
  try {
    mkdirSync(directory, { recursive: true });
    const file = logFilePath(directory);
    rotateWhenFull(file);
    appendFileSync(file, `${now().toLocaleString(TIMESTAMP_LOCALE)}  ${message}\n`, "utf8");
  } catch {
    // A log is never worth an error the app has to handle
  }
}
