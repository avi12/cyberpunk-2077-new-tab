/**
 * Who this app serves, what Edge knows it by, and where it keeps the two files it writes.
 *
 * `extension-identity.json` is generated from the extension's keypair by `scripts/generate-key.mjs`
 * and travels with the app, because the app is distributed on its own: it is the one place either
 * side reads the permanent extension id from, so the manifest and the allowed origin cannot drift
 * apart.
 */

import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

/** Where the app's own files live, which inside an MSIX package is read-only. */
export const APP_DIR = join(dirname(fileURLToPath(import.meta.url)), "..");

export const LOCAL_APP_DATA = process.env.LOCALAPPDATA || join(homedir(), "AppData", "Local");

/**
 * Everything the installer writes goes here rather than next to the app: packaged, `APP_DIR` cannot
 * be written to, and its name carries the package version, so a path baked under it would stop
 * resolving on the next update. The package manifest names the folder too, to exempt it from write
 * virtualization, which is why the leaf is its own constant.
 */
export const APP_DATA_FOLDER = "Cyberpunk Journeys";

export const APP_DATA_DIR = join(LOCAL_APP_DATA, APP_DATA_FOLDER);

export const HOST_NAME = "com.avi12.cyberpunk_journeys";
export const HOST_DESCRIPTION = "Reads Edge's local Copilot Journeys and tips for the Cyberpunk 2077 new tab";

/**
 * The app execution alias the MSIX publishes for the native messaging endpoint. It is the contract
 * between the package manifest, which declares it, and the installer, which points Edge at it.
 */
export const HOST_ALIAS = "cyberpunk-journeys-host.exe";

const { extensionId } = JSON.parse(readFileSync(join(APP_DIR, "extension-identity.json"), "utf8"));

export const EXTENSION_ID = extensionId;
