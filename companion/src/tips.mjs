/**
 * Reading Edge's Copilot tips cache. Where a journey is generated for one person out of their own
 * browsing, the tips are the opposite: one catalogue Microsoft ships to everybody, which Edge
 * fetches and writes under the profile verbatim. So this read is a `JSON.parse` of one small file,
 * with none of the snapshot copying the journeys database needs.
 *
 * Which three of them a new tab shows is the extension's decision, not this app's - it hands over
 * the catalogue as Edge cached it.
 */

import { copilotTipsPath, IS_SUPPORTED_PLATFORM, resolveProfile } from "./edge-paths.mjs";
import { readFileSync, statSync } from "node:fs";
import process from "node:process";

/** Always resolves to an answer - a refusal is a result, not an exception. */
export function readTips(profile) {
  if (!IS_SUPPORTED_PLATFORM) {
    return {
      ok: false,
      error: `Edge only caches Copilot tips on Windows, not on ${process.platform}`
    };
  }

  const candidate = resolveProfile({
    profile,
    fileForProfile: copilotTipsPath
  });
  if (!candidate) {
    return {
      ok: false,
      error: "No Edge profile on this machine has cached any Copilot tips yet"
    };
  }

  const cached = JSON.parse(readFileSync(candidate.filePath, "utf8"));

  return {
    ok: true,
    profile: candidate.profile,
    language: typeof cached?.language === "string" ? cached.language : null,
    /*
     * When Edge last replaced the file, which is the only thing that says whether the catalogue has
     * actually moved on. Nothing inside it is versioned, so the write time is the version.
     */
    cachedTime: new Date(statSync(candidate.filePath).mtimeMs).toISOString(),
    tips: Array.isArray(cached?.tips) ? cached.tips : []
  };
}
