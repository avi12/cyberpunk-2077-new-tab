import { readFileSync, statSync } from "node:fs";

import { resolveTipsProfile } from "./edge-paths.ts";
import type { ProfileLocation } from "./edge-paths.ts";
import { appDataDirectory } from "./identity.ts";
import { writeLog } from "./log.ts";
import { Answer } from "./payload.ts";
import { rawArrayMember, rawTextMember, readRootObject } from "./raw-json.ts";

const BYTE_ORDER_MARK = /^﻿/;

/** When Edge last wrote the tips cache, which is the whole of telling whether the tips moved; 0 where there is none */
// eslint-disable-next-line no-restricted-syntax -- the signature is fixed by docs/parity-plan.md
export function tipsCachedAt(profile: string, location: ProfileLocation = {}) {
  const candidate = resolveTipsProfile({
    profile,
    location
  });
  const isCandidateIsMissing2 = candidate === undefined;
  if (isCandidateIsMissing2) {
    return 0;
  }

  try {
    return statSync(candidate.path).mtimeMs;
  } catch {
    return 0;
  }
}

/** Always answers; a refusal is a result, not an exception */
// eslint-disable-next-line no-restricted-syntax -- the signature is fixed by docs/parity-plan.md
export function readTips(profile: string, location: ProfileLocation = {}) {
  const candidate = resolveTipsProfile({
    profile,
    location
  });
  const isCandidateIsMissing = candidate === undefined;
  if (isCandidateIsMissing) {
    return Answer.nothingToRead("No Edge profile on this machine has cached any Copilot tips yet");
  }

  try {
    const cached = readRootObject(readFileSync(candidate.path, "utf8").replace(BYTE_ORDER_MARK, ""));

    return Answer.success()
      .addText({
        name: "profile",
        value: candidate.profile
      })
      .addRaw({
        name: "language",
        rawJson: rawTextMember({
          members: cached,
          name: "language"
        })
      })
      .addRaw({
        name: "tips",
        rawJson: rawArrayMember({
          members: cached,
          name: "tips"
        })
      });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    writeLog(`tips: could not be read - ${message}`, { directory: location.appDataDirectory ?? appDataDirectory() });

    return Answer.refusal(`Edge's Copilot tips cache could not be read - ${message}`);
  }
}
