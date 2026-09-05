/**
 * Whether Windows starts the tray at login.
 *
 * The `Run` key holds a command line rather than a path, so the value has the same two shapes the
 * native messaging launcher does: packaged, the app execution alias the package publishes for the
 * tray, because the payload itself lives where nothing else is allowed to read it; unpackaged, the
 * Node that is running right now plus the script, so the entry never depends on whatever `PATH` the
 * login session happens to have.
 *
 * Nothing is written here unless the user asks for it - a missing value is the whole of "off".
 */

import { nodeArguments } from "./bootstrap.mjs";
import { APP_DIR, LOCAL_APP_DATA } from "./identity.mjs";
import { execFileSync } from "node:child_process";
import { join, sep } from "node:path";
import process from "node:process";

const RUN_KEY = [
  "HKCU",
  "Software",
  "Microsoft",
  "Windows",
  "CurrentVersion",
  "Run"
].join("\\");

const RUN_VALUE_NAME = "Cyberpunk Journeys";

/**
 * `reg` is a console program, and without this every call to it flashes a console window across the
 * screen - which a resident app asking the registry a question has no business doing.
 */
const READS_THE_REGISTRY = {
  stdio: "ignore",
  windowsHide: true
};

/**
 * The app execution alias the MSIX publishes for the tray, the counterpart of `HOST_ALIAS`. It is
 * the contract between the package manifest, which declares it, and this, which points Windows at
 * it.
 */
const TRAY_ALIAS = "cyberpunk-journeys-tray.exe";

const TRAY_SCRIPT = "tray.mjs";

/**
 * Inside its package the app runs from `WindowsApps`, and that is the one thing telling it apart
 * from a checkout. Two things turn on it - the command that starts the tray and the paths an
 * install points Edge at - so it is decided once, here.
 */
export const IS_PACKAGED = APP_DIR.includes(`${sep}WindowsApps${sep}`);

const aliasTrayPath = join(LOCAL_APP_DATA, "Microsoft", "WindowsApps", TRAY_ALIAS);
const trayScriptPath = join(APP_DIR, "src", TRAY_SCRIPT);

function startCommand() {
  if (IS_PACKAGED) {
    return `"${aliasTrayPath}" ${nodeArguments({ script: TRAY_SCRIPT })}`;
  }

  return `"${process.execPath}" "${trayScriptPath}"`;
}

export function isStartWithWindows() {
  try {
    execFileSync("reg", ["query", RUN_KEY, "/v", RUN_VALUE_NAME], READS_THE_REGISTRY);

    return true;
  } catch {
    return false;
  }
}

/**
 * Turning it on rewrites the command rather than trusting the one already there: an update moves
 * the app, and the entry that survived it is the one nobody looked at.
 *
 * Answers with what the key says afterwards, read back rather than assumed.
 */
export function setStartWithWindows(isEnabled) {
  if (!isEnabled) {
    try {
      execFileSync("reg", ["delete", RUN_KEY, "/v", RUN_VALUE_NAME, "/f"], READS_THE_REGISTRY);
    } catch {
      // The value is already gone, which is the state this asked for.
    }

    return isStartWithWindows();
  }

  execFileSync(
    "reg",
    ["add", RUN_KEY, "/v", RUN_VALUE_NAME, "/t", "REG_SZ", "/d", startCommand(), "/f"],
    READS_THE_REGISTRY
  );

  return isStartWithWindows();
}
