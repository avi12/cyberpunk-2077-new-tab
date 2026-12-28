/** Runs the companion app's own scripts, which take everything from the paths they sit at */

import { spawn } from "node:child_process";
import { join } from "node:path";
import process from "node:process";

const PACKAGING_DIR = join(import.meta.dirname, "..", "companion", "packaging");

const args = process.argv.slice(2);
const IS_PACKAGING = args[0] === "package";
const script = join(PACKAGING_DIR, IS_PACKAGING ? "build.mjs" : "companion.mjs");
spawn(process.execPath, [script, ...(IS_PACKAGING ? args.slice(1) : args)], { stdio: "inherit" }).on("exit", code =>
  process.exit(code ?? 0)
);
