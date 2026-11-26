// Owns the browser window for a dev session, through the same web-ext launcher and kept profiles as
// `ext:sideload`.
//
// Usage (by the dev server): `node tools/assets/browser-host.mjs <browser> [profile directory]`

import process from "node:process";
import { setTimeout as wait } from "node:timers/promises";

import {
  buildOutputDirectory,
  CDP_PORT,
  devOutputDirectory,
  devServerPort,
  FIREFOX_BIDI_PORT,
  launchBrowser,
  reloadExtension
} from "#scripts/browser.mjs";

import { serveRequests } from "./json-lines.mjs";

const RELOAD_WAIT_MS = 15_000;
const BROWSER_EXIT_MS = 5000;

const [browser, profileDirectory] = process.argv.slice(2);
const IS_FIREFOX = browser === "firefox";

let runner = null;

function outputDirectory() {
  return IS_FIREFOX ? buildOutputDirectory(browser) : devOutputDirectory(browser);
}

/* Ctrl+C reaches the whole console; the dev server ends this process by closing its stdin instead. */
process.on("SIGINT", () => undefined);

/* Node would end the session on an unhandled rejection, and the ones a browser raises are transient. */
process.on("unhandledRejection", reason => {
  console.error("[dev] something failed in the background and was survived:", reason);
});

await serveRequests({
  describe: () => ({
    debugPort: IS_FIREFOX ? FIREFOX_BIDI_PORT : CDP_PORT,
    devServerPort: devServerPort(browser),
    outputDirectory: outputDirectory()
  }),
  async launch() {
    runner = await launchBrowser({
      browser,
      sourceDir: outputDirectory(),
      profileDirectory
    });
  },
  /* Raced, because a browser that never answers would otherwise leave every later save dropped. */
  reload: () =>
    Promise.race([
      reloadExtension({
        runner,
        browser
      }).catch(() => false),
      wait(RELOAD_WAIT_MS, false, { ref: false })
    ])
});

/* Raced, so a browser that will not close cannot keep this process half alive. */
await Promise.race([runner?.exit().catch(() => undefined), wait(BROWSER_EXIT_MS)]);
process.exit(0);
