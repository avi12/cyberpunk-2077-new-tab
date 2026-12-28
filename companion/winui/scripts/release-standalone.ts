import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

import { buildSetupExes, createRelease } from "winui-svelte/updater";

/**
 * Builds the standalone release: the payload zipped into `cyber-journeys-<version>.zip`, `releases.json` for
 * `winui-svelte/updater`, and the setup exes that install it for the current user, in `.output/companion-winui/standalone`
 *
 *   node scripts/release-standalone.ts [--base-url=<a test host>] [--skip-build]
 *   node scripts/release-standalone.ts --stage-only [--skip-build]
 *
 * The app reads `<base-url>/releases.json`, by default from the `companion-feed` GitHub release. The feed there is
 * extended, so the setup exe of an earlier version still finds the version it is pinned to
 * `--stage-only` writes just the payload, with no feed, for the sandbox tests: an app with no feed is never
 * registered as an installed program and never updates itself
 */
import { VARIANT } from "#src/core/variants.ts";

import { build, COMPANION_VERSION, OUTPUT_DIRECTORY, stagePayload } from "./payload.ts";

const RELEASE_NAME = "cyber-journeys";
const FEED_FILE = "releases.json";
const BASE_URL_FLAG = "--base-url=";
const GITHUB_FEED_URL = "https://github.com/avi12/cyberpunk-2077-new-tab/releases/download/companion-feed";
const HTTP_NOT_FOUND = 404;
const STAGE_DIRECTORY = join(OUTPUT_DIRECTORY, "stage-standalone");
const RELEASE_DIRECTORY = join(OUTPUT_DIRECTORY, "standalone");
const SETUP_CRATE_DIRECTORY = fileURLToPath(new URL("../src-tauri/setup/", import.meta.url));

const IS_STAGE_ONLY = process.argv.includes("--stage-only");
const BASE_URL =
  process.argv
    .slice(2)
    .find(argument => argument.startsWith(BASE_URL_FLAG))
    ?.slice(BASE_URL_FLAG.length) ?? GITHUB_FEED_URL;

const FEED_URL = IS_STAGE_ONLY ? "" : `${BASE_URL.replace(/\/+$/u, "")}/${FEED_FILE}`;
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
const published = await fetch(FEED_URL, { cache: "no-store" });
if (published.ok) {
  writeFileSync(join(RELEASE_DIRECTORY, FEED_FILE), await published.text(), "utf8");
} else if (published.status !== HTTP_NOT_FOUND) {
  throw new Error(`${FEED_URL} answered HTTP ${published.status}`);
}

const release = await createRelease({
  appDirectory: STAGE_DIRECTORY,
  name: RELEASE_NAME,
  version: COMPANION_VERSION,
  outputDirectory: RELEASE_DIRECTORY
});
await buildSetupExes({
  crateDirectory: SETUP_CRATE_DIRECTORY,
  binaryName: "cyber-journeys-setup",
  feedUrl: FEED_URL,
  name: RELEASE_NAME,
  version: COMPANION_VERSION,
  outputDirectory: RELEASE_DIRECTORY
});
console.log(`${release.file}: ${release.size} bytes, sha256 ${release.sha256}`);
