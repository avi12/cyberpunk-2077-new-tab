/** The browser launch behind `ext:sideload`. */

import { existsSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";

import webExt from "web-ext";

export const CDP_PORT = 9223;

/**
 * WebDriver BiDi, not CDP - Firefox 156 dropped CDP. `--remote-allow-system-access` and
 * `MOZ_REMOTE_ALLOW_SYSTEM_ACCESS` are both set, or BiDi refuses to navigate to or evaluate in
 * `moz-extension://` - Firefox 160 reads only the variable.
 */
const FIREFOX_BIDI_PORT = 9224;

export const PROJECT_ROOT = resolve(import.meta.dirname, "..");

/**
 * Kept, or every launch leaves a fresh `tmp-web-ext-*` behind in the temp directory. Outside the
 * project, so nothing watching it trips over the files a running browser holds locked.
 */
const PROFILES_DIRECTORY = join(
  process.env.LOCALAPPDATA || join(homedir(), ".cache"),
  "cyberpunk-2077-new-tab",
  "user-profiles"
);

/** Git-ignored, because the paths are one machine's. Without it web-ext finds its own. */
const LOCAL_BINARIES_CONFIG = join(PROJECT_ROOT, "web-ext.config.ts");

async function localBinaries() {
  if (!existsSync(LOCAL_BINARIES_CONFIG)) {
    return {};
  }

  const config = await import(pathToFileURL(LOCAL_BINARIES_CONFIG).href);

  return config.default?.binaries ?? {};
}

/*
 * Chrome 137+ keeps a `--load-extension` extension disabled until developer mode is on, and this
 * cannot be automated: the preference sits behind an HMAC in `Secure Preferences`, and toggling it
 * over CDP resets the extension service mid-load. So it is one press by hand on
 * `chrome://extensions`, remembered by the kept profile.
 */

/** `noReload` because a sideloaded build is what it is: nothing rebuilds it. */
export async function launchBrowser({
  browser,
  sourceDir,
  port = CDP_PORT,
  profileDirectory: profile = join(PROFILES_DIRECTORY, browser)
}) {
  const binaries = await localBinaries();
  const isFirefox = browser === "firefox";

  /* chrome-launcher writes its log into the profile before creating it. */
  mkdirSync(profile, { recursive: true });

  if (isFirefox) {
    process.env.MOZ_REMOTE_ALLOW_SYSTEM_ACCESS = "1";
  }

  const firefoxOptions = {
    target: "firefox-desktop",
    firefox: binaries.firefox,
    firefoxProfile: profile,
    args: ["--remote-debugging-port", String(FIREFOX_BIDI_PORT), "--remote-allow-system-access"]
  };

  const chromiumOptions = {
    target: "chromium",
    chromiumBinary: binaries[browser],
    chromiumProfile: profile,
    args: [
      `--remote-debugging-port=${port}`,
      "--remote-debugging-address=127.0.0.1",
      "--no-first-run",
      "--no-default-browser-check"
    ]
  };

  return webExt.cmd.run(
    {
      sourceDir,
      keepProfileChanges: true,
      noReload: true,
      noInput: true,
      ...(isFirefox ? firefoxOptions : chromiumOptions)
    },
    { shouldExitProgram: false }
  );
}
