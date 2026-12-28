/**
 * The package's tile and Store images, rendered from `scripts/cyberpunk-logo.ico` - the same file
 * the extension's icons come from, so the app and the extension it serves cannot drift apart.
 *
 * The mark is a filled square, so tiles are drawn edge to edge and the manifest's `BackgroundColor`
 * matches it; only the small icon, which Windows shows unplated next to other apps' icons, is inset
 * the way the extension's toolbar icon is.
 *
 * Nothing here is larger than the 256px source. Windows resamples a missing size itself, and it does
 * it from a sharp image rather than from one this script has already blown up.
 */

import { encodePng, ICON_ARTWORK_RATIO, readLogo, renderLogo } from "../../scripts/lib/logo.mjs";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const LOGO_ICO = join(import.meta.dirname, "..", "..", "scripts", "cyberpunk-logo.ico");

const TILE_ARTWORK_RATIO = 1;

/**
 * `scale-*` is the display scaling Windows picks the file for; `targetsize-*` is a small icon asked
 * for at an exact pixel size, unplated, for the taskbar, the app list and Alt+Tab. An image is square
 * unless it names a height.
 */
const IMAGES = [
  {
    name: "StoreLogo.png",
    width: 50
  },
  {
    name: "StoreLogo.scale-200.png",
    width: 100
  },
  {
    name: "Square44x44Logo.png",
    width: 44,
    artworkRatio: ICON_ARTWORK_RATIO
  },
  {
    name: "Square44x44Logo.scale-200.png",
    width: 88,
    artworkRatio: ICON_ARTWORK_RATIO
  },
  ...[16, 24, 32, 48, 256].map(size => ({
    name: `Square44x44Logo.targetsize-${size}.png`,
    width: size,
    artworkRatio: ICON_ARTWORK_RATIO
  })),
  {
    name: "Square71x71Logo.png",
    width: 71
  },
  {
    name: "Square71x71Logo.scale-200.png",
    width: 142
  },
  {
    name: "Square150x150Logo.png",
    width: 150
  },
  {
    name: "Wide310x150Logo.png",
    width: 310,
    height: 150
  }
];

/** Writes the whole set into `directory`. */
export function writeAssets(directory) {
  mkdirSync(directory, { recursive: true });
  const source = readLogo(LOGO_ICO);

  for (const { name, width, height = width, artworkRatio = TILE_ARTWORK_RATIO } of IMAGES) {
    const image = renderLogo({
      source,
      width,
      height,
      artworkRatio
    });
    writeFileSync(join(directory, name), encodePng(image));
  }
}
