/**
 * Getting hold of the tray icon binary, which is `tray-view.cs` compiled by the C# compiler that
 * ships inside the .NET Framework on every supported Windows. Nothing has to be installed for that
 * to work, and nothing has to be added to the payload beyond a source file.
 *
 * Packaged, the binary is compiled into the payload by the package build, so it is covered by the
 * package's signature and used exactly as it is found. Anywhere else it is compiled once into
 * `APP_DATA_DIR` - the only directory the app may write to - and rebuilt whenever the source has
 * moved on.
 *
 * The icon is a view, not the app. Every way of not getting one answers with an empty path, and the
 * companion goes on answering Edge without it.
 */

import { APP_DATA_DIR, APP_DIR } from "./identity.mjs";
import { log } from "./log.mjs";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, statSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";

const BINARY_NAME = "tray-view.exe";

const sourcePath = join(APP_DIR, "src", "tray-view.cs");

/** Where the package build leaves it, next to the source it was built from. */
const shippedPath = join(APP_DIR, "src", BINARY_NAME);

const compiledPath = join(APP_DATA_DIR, BINARY_NAME);

const cscPath = join(
  process.env.WINDIR ?? "C:\\Windows",
  "Microsoft.NET",
  "Framework64",
  "v4.0.30319",
  "csc.exe"
);

function modifiedMs(path) {
  return statSync(path, { throwIfNoEntry: false })?.mtimeMs ?? 0;
}

function isBuilt(path) {
  return existsSync(path) && modifiedMs(path) >= modifiedMs(sourcePath);
}

/** Whatever the compiler had to say, which for `csc` is stdout as often as it is stderr. */
function complaint(error) {
  const printed = [error?.stdout, error?.stderr].map(part => String(part ?? "").trim());

  return printed.filter(Boolean).join(" ") || String(error?.message ?? error);
}

function compile() {
  if (!existsSync(cscPath)) {
    throw new Error(`the C# compiler is not at ${cscPath}`);
  }

  mkdirSync(APP_DATA_DIR, { recursive: true });
  // `winexe` is the whole difference between an icon and an icon with a console window behind it.
  execFileSync(cscPath, [
    "/nologo",
    "/target:winexe",
    `/out:${compiledPath}`,
    "/reference:System.Windows.Forms.dll",
    "/reference:System.Drawing.dll",
    sourcePath
  ], {
    stdio: "pipe",
    // The compiler is a console program, and a build is no reason to flash a window at anyone.
    windowsHide: true
  });
  log(`compiled the tray view - ${compiledPath}`);

  return compiledPath;
}

/** The binary to run, or an empty string when there is no icon to be had. */
export function trayViewPath() {
  if (isBuilt(shippedPath)) {
    return shippedPath;
  }

  if (isBuilt(compiledPath)) {
    return compiledPath;
  }

  try {
    return compile();
  } catch (error) {
    log(`no tray icon - the view would not compile: ${complaint(error)}`);

    return "";
  }
}
