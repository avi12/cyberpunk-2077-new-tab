import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

import { buildSetupExes, createRelease } from "winui-svelte/updater";

/**
 * Builds the standalone release: the payload zipped into `cyber-journeys-<version>.zip`, `releases.json` for
 * `winui-svelte/updater`, and the setup exes that install it for the current user, in `.output/companion-winui/standalone`
 *
 *   node scripts/release-standalone.ts --base-url=<where the folder is hosted> [--skip-build]
 *   node scripts/release-standalone.ts --stage-only [--skip-build]
 *
 * `--base-url` is where the update feed is served; the app reads `<base-url>/releases.json`
 * `--stage-only` writes just the payload, with no feed, for the sandbox tests: an app with no feed is never
 * registered as an installed program and never updates itself
 */
import { VARIANT } from "#src/core/variants.ts";

import { build, companionVersion, OUTPUT_DIRECTORY, stagePayload } from "./payload.ts";

const RELEASE_NAME = "cyber-journeys";
const FEED_FILE = "releases.json";
const BASE_URL_FLAG = "--base-url=";
const STAGE_DIRECTORY = join(OUTPUT_DIRECTORY, "stage-standalone");
const RELEASE_DIRECTORY = join(OUTPUT_DIRECTORY, "standalone");
const SETUP_CRATE_DIRECTORY = fileURLToPath(new URL("../src-tauri/setup/", import.meta.url));

const IS_STAGE_ONLY = process.argv.includes("--stage-only");
const BASE_URL =
  process.argv
    .slice(2)
    .find(argument => argument.startsWith(BASE_URL_FLAG))
    ?.slice(BASE_URL_FLAG.length) ?? "";
const IS_BASE_URL_MISSING = BASE_URL.length === 0;
const IS_REFUSED = IS_BASE_URL_MISSING && !IS_STAGE_ONLY;
if (IS_REFUSED) {
  throw new Error("pass --base-url=<where the release folder is hosted>: the app needs it to find updates");
}

const HAS_FEED = !IS_BASE_URL_MISSING && !IS_STAGE_ONLY;
const FEED_URL = HAS_FEED ? `${BASE_URL.replace(/\/+$/u, "")}/${FEED_FILE}` : "";
const version = companionVersion();
if (!process.argv.includes("--skip-build")) {
  build();
}

await stagePayload({
  directory: STAGE_DIRECTORY,
  variant: VARIANT.STANDALONE,
  updateFeedUrl: FEED_URL
});

if (IS_STAGE_ONLY) {
  process.exit(0);
}

rmSync(RELEASE_DIRECTORY, {
  recursive: true,
  force: true
});
mkdirSync(RELEASE_DIRECTORY, { recursive: true });
const release = await createRelease({
  appDirectory: STAGE_DIRECTORY,
  name: RELEASE_NAME,
  version,
  outputDirectory: RELEASE_DIRECTORY
});
await buildSetupExes({
  crateDirectory: SETUP_CRATE_DIRECTORY,
  binaryName: "cyber-journeys-setup",
  feedUrl: FEED_URL,
  name: RELEASE_NAME,
  version,
  outputDirectory: RELEASE_DIRECTORY
});
console.log(`${release.file}: ${release.size} bytes, sha256 ${release.sha256}`);
