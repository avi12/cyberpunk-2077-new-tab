/**
 * One line per thing worth knowing later, written to the one directory a packaged copy of this app
 * is allowed to write to - the package manifest exempts `APP_DATA_DIR` from write virtualization, so
 * a log left anywhere else would land in a private copy nobody can open.
 *
 * Nothing here may throw. A missing directory, a file someone has open, a full disk: each of them
 * costs a line and nothing more, because a log that breaks the app is worse than no log at all.
 */

import { APP_DATA_DIR } from "./identity.mjs";
import { appendFileSync, mkdirSync, renameSync, statSync } from "node:fs";
import { join } from "node:path";

/** Exported so the tray reveals this file rather than spelling the path a second time. */
export const LOG_PATH = join(APP_DATA_DIR, "companion.log");

/**
 * The cap, and the scheme it enforces: when the log outgrows it, it becomes the one previous log and
 * a new one starts. Two files, never three, so recent history survives and the pair stays bounded.
 */
const MAX_LOG_BYTES = 256 * 1024;
const PREVIOUS_LOG_PATH = `${LOG_PATH}.1`;

const TIMESTAMP_FORMAT = new Intl.DateTimeFormat(undefined, {
  dateStyle: "short",
  timeStyle: "medium"
});

function rotateWhenFull() {
  const { size = 0 } = statSync(LOG_PATH, { throwIfNoEntry: false }) ?? {};
  if (size < MAX_LOG_BYTES) {
    return;
  }

  renameSync(LOG_PATH, PREVIOUS_LOG_PATH);
}

/**
 * Written synchronously on purpose: the host answers and exits in the same breath, and a queued
 * write would be thrown away with the process before it ever reached the disk.
 */
export function log(message) {
  try {
    mkdirSync(APP_DATA_DIR, { recursive: true });
    rotateWhenFull();
    appendFileSync(LOG_PATH, `${TIMESTAMP_FORMAT.format(new Date())}  ${message}\n`, "utf8");
  } catch {
    // Said once, here: a log is never worth an error the app has to handle.
  }
}
