/**
 * Builds the companion's MSIX from the app in `winui/`.
 *
 *   bun run journeys:package             stage the payload and pack it
 *   bun run journeys:package --sign      ...and sign it with a self-signed certificate
 *   bun run journeys:package --register  ...or skip packing and register the staged files in place
 *
 * Everything is `winui/scripts/package-msix.ts`, which takes the same flags, and the result lands in
 * `.output/companion-winui/`. `--register` is the one to test with: it needs Developer Mode rather
 * than a signature, and it installs the very layout that goes into the package.
 */

import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const WINUI_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "winui");

execFileSync(process.execPath, [join("scripts", "package-msix.ts"), ...process.argv.slice(2)], {
  cwd: WINUI_DIR,
  stdio: "inherit"
});
