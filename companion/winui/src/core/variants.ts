/**
 * The builds of the app: the Store one runs from an MSIX package; the standalone one is a per-user
 * Squirrel-style install (`app-x.y.z` folders under `%LOCALAPPDATA%\Cyber Journeys`) that updates itself; the
 * Steam one is installed, updated and removed in a library folder and runs from a copy outside it, unpackaged
 */
export const VARIANT = {
  STORE: "store",
  STANDALONE: "standalone",
  STEAM: "steam"
} as const;

export type Variant = (typeof VARIANT)[keyof typeof VARIANT];

/** The file the build writes beside the launcher to say which variant the payload is */
export const VARIANT_FILE_NAME = "variant.json";

/** The package identity and the two execution aliases of the Store package, which the manifest and the app both read */
export const STORE_PACKAGE = {
  PACKAGE_NAME: "avi12.CyberpunkJourneys",
  TRAY_ALIAS: "cyber-journeys-tray.exe",
  HOST_ALIAS: "cyber-journeys-host.exe"
} as const;

/** The file the build writes beside the launcher with what a packaged app cannot read from the repository */
export const IDENTITY_FILE_NAME = "identity.json";

/** The folder of the Steam depot that only Steam's install script reads */
export const REDIST_FOLDER = "redist";

/** Set by the launcher crate on every child: the `app-x.y.z` folder it runs from, and the install root above it */
export const APP_DIRECTORY_ENV = "WINUI_SVELTE_APP_DIR";
export const INSTALL_ROOT_ENV = "WINUI_SVELTE_INSTALL_ROOT";

/** The launcher every version folder holds, and the copy in the install root that starts the newest folder */
export const LAUNCHER_FILE_NAME = "cyber-journeys.exe";
