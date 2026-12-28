/** To change the logo, replace `scripts/cyberpunk-logo.ico` and re-run `bun run icons:generate`. */

import { writeFileSync } from "node:fs";
import { join } from "node:path";

import { encodePng, ICON_ARTWORK_RATIO, LOGO_ICO, readLogo, renderLogo } from "./lib/logo.mjs";

const ICON_DIR = join(import.meta.dirname, "..", "src", "public", "icon");

/** 16 favicon, 24/32 toolbar at 1.5x/2x, 48 extensions page, 96 Firefox, 128 install prompt and store. */
const ICON_SIZES = [16, 24, 32, 48, 96, 128];

const source = readLogo(LOGO_ICO);
for (const size of ICON_SIZES) {
  const file = join(ICON_DIR, `${size}.png`);
  writeFileSync(
    file,
    encodePng(
      renderLogo({
        source,
        width: size,
        height: size,
        artworkRatio: ICON_ARTWORK_RATIO
      })
    )
  );
  console.log(`wrote ${file}`);
}
