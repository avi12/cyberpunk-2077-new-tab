/**
 * `companion/` is a private submodule, so a public clone has none - this says so in a sentence
 * instead of throwing a module resolution error.
 */

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";

const PACKAGING_DIR = join(import.meta.dirname, "..", "companion", "packaging");

const args = process.argv.slice(2);
const IS_PACKAGING = args[0] === "package";
const script = join(PACKAGING_DIR, IS_PACKAGING ? "build.mjs" : "companion.mjs");
if (!existsSync(script)) {
  console.info(
    [
      "The companion app is not part of this checkout.",
      "",
      "The extension is open source and complete on its own - the new tab works without the app, and",
      "shows one line where the Copilot cards would be. The companion is a paid Microsoft Store",
      "download, and its source is closed, so `companion/` is absent here by design.",
      "",
      "https://github.com/avi12/cyberpunk-2077-new-tab#companion"
    ].join("\n")
  );
  process.exit(0);
}

spawn(process.execPath, [script, ...(IS_PACKAGING ? args.slice(1) : args)], { stdio: "inherit" }).on("exit", code =>
  process.exit(code ?? 0)
);
