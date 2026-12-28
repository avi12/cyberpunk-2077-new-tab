/**
 * Builds the app and stages the payload into the directory it is given, the way a checkout runs it
 *
 *   node scripts/stage-checkout.ts <directory>
 *
 * It is the standalone payload with no update feed, so the staged app never updates itself
 */
import process from "node:process";

import { VARIANT } from "#src/core/variants.ts";

import { build, stagePayload } from "./payload.ts";

const [directory] = process.argv.slice(2);
const IS_DIRECTORY_MISSING = directory === undefined;
if (IS_DIRECTORY_MISSING) {
  throw new Error("usage: node scripts/stage-checkout.ts <directory>");
}

build();
await stagePayload({
  directory,
  variant: VARIANT.STANDALONE
});
