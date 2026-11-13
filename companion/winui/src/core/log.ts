import { appendFileSync, mkdirSync, renameSync, rmSync, statSync } from "node:fs";
import path from "node:path";

import { appDataDirectory } from "./identity.ts";

const LOG_FILE_NAME = "companion.log";

const BYTES_PER_KIBIBYTE = 1024;

const MAXIMUM_LOG_KIBIBYTES = 256;

const MAXIMUM_LOG_BYTES = MAXIMUM_LOG_KIBIBYTES * BYTES_PER_KIBIBYTE;

const PAD_WIDTH = 2;

function pad(value: number) {
  return String(value).padStart(PAD_WIDTH, "0");
}

function timestamp(now: Date) {
  const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;

  return `${date} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
}

export function logFilePath(directory = appDataDirectory()) {
  return path.join(directory, LOG_FILE_NAME);
}

function rotateWhenFull(file: string) {
  const current = statSync(file, { throwIfNoEntry: false });
  const isFull = current !== undefined && current.size >= MAXIMUM_LOG_BYTES;
  if (!isFull) {
    return;
  }

  rmSync(`${file}.1`, { force: true });
  renameSync(file, `${file}.1`);
}

/** Appends `yyyy-MM-dd HH:mm:ss  message` in local time; rotates at 256 KiB to `.log.1`; never throws */
// eslint-disable-next-line no-restricted-syntax -- the signature is fixed by docs/parity-plan.md
export function writeLog(
  message: string,
  {
    directory = appDataDirectory(),
    now = () => new Date()
  }: {
    directory?: string;
    now?: () => Date;
  } = {}
) {
  try {
    mkdirSync(directory, { recursive: true });
    const file = logFilePath(directory);
    rotateWhenFull(file);
    appendFileSync(file, `${timestamp(now())}  ${message}\n`, "utf8");
  } catch {
    // A log is never worth an error the app has to handle
  }
}
