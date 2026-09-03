/**
 * Reading Edge's journeys database. The one piece of real work this app does; everything else is
 * plumbing that carries the answer to the extension.
 *
 * Requires Node >= 22.5, for the built-in `node:sqlite`.
 */

import { IS_SUPPORTED_PLATFORM, journeysDbPath, resolveProfile } from "./edge-paths.mjs";
import { copyFileSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { DatabaseSync } from "node:sqlite";

/** Edge stores the snapshot time as a Windows filetime; this is its offset from the Unix epoch. */
const FILETIME_UNIX_OFFSET_MS = 11_644_473_600_000;
const MICROSECONDS_PER_MS = 1000n;

/** The write-ahead log and shared-memory sidecars; only the database itself is required. */
const DB_FILE_SUFFIXES = ["", "-wal", "-shm"];

/**
 * Edge holds the database open with a live write-ahead log, so the file set is copied to a temp
 * directory and the copy is what gets opened - a snapshot read that never contends with the writer.
 */
function readNewestSnapshot(dbPath) {
  const tempDir = mkdtempSync(join(tmpdir(), "cyberpunk-journeys-"));
  const dbCopy = join(tempDir, "EdgeJourneys.db");
  try {
    for (const suffix of DB_FILE_SUFFIXES) {
      if (existsSync(dbPath + suffix)) {
        copyFileSync(dbPath + suffix, dbCopy + suffix);
      }
    }

    const db = new DatabaseSync(dbCopy);
    const statement = db.prepare(
      "SELECT time_stamp, journeys_data FROM journeys_data ORDER BY time_stamp DESC LIMIT 1"
    );
    // `time_stamp` is a filetime in microseconds, larger than a Number holds safely.
    statement.setReadBigInts(true);
    const row = statement.get();
    db.close();

    if (!row) {
      return null;
    }

    const snapshotMs = Number(row.time_stamp / MICROSECONDS_PER_MS) - FILETIME_UNIX_OFFSET_MS;
    const parsed = JSON.parse(row.journeys_data);

    return {
      journeys: Array.isArray(parsed?.journeys) ? parsed.journeys : [],
      snapshotTime: new Date(snapshotMs).toISOString()
    };
  } finally {
    rmSync(tempDir, {
      recursive: true,
      force: true
    });
  }
}

/** Always resolves to an answer - a refusal is a result, not an exception. */
export function readJourneys(profile) {
  if (!IS_SUPPORTED_PLATFORM) {
    return {
      ok: false,
      error: `Edge only stores journeys on Windows, not on ${process.platform}`
    };
  }

  const candidate = resolveProfile({
    profile,
    fileForProfile: journeysDbPath
  });
  if (!candidate) {
    return {
      ok: false,
      error: "No Edge profile on this machine has generated any journeys yet"
    };
  }

  const snapshot = readNewestSnapshot(candidate.filePath);

  return {
    ok: true,
    profile: candidate.profile,
    journeys: snapshot?.journeys ?? [],
    snapshotTime: snapshot?.snapshotTime ?? null
  };
}
