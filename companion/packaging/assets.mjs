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

import { encodePng, readLogo, renderLogo } from "../../scripts/lib/logo.mjs";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const LOGO_ICO = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "scripts", "cyberpunk-logo.ico");

/** The inset the extension's icons use, so the two icon sets read as the same mark. */
const ICON_ARTWORK_RATIO = 96 / 128;
const TILE_ARTWORK_RATIO = 1;

/**
 * `scale-*` is the display scaling Windows picks the file for; `targetsize-*` is a small icon asked
 * for at an exact pixel size, unplated, for the taskbar, the app list and Alt+Tab.
 */
const IMAGES = [
  {
    name: "StoreLogo.png",
    width: 50,
    height: 50,
    artworkRatio: TILE_ARTWORK_RATIO
  },
  {
    name: "StoreLogo.scale-200.png",
    width: 100,
    height: 100,
    artworkRatio: TILE_ARTWORK_RATIO
  },
  {
    name: "Square44x44Logo.png",
    width: 44,
    height: 44,
    artworkRatio: ICON_ARTWORK_RATIO
  },
  {
    name: "Square44x44Logo.scale-200.png",
    width: 88,
    height: 88,
    artworkRatio: ICON_ARTWORK_RATIO
  },
  ...[16, 24, 32, 48, 256].map(size => ({
    name: `Square44x44Logo.targetsize-${size}.png`,
    width: size,
    height: size,
    artworkRatio: ICON_ARTWORK_RATIO
  })),
  {
    name: "Square71x71Logo.png",
    width: 71,
    height: 71,
    artworkRatio: TILE_ARTWORK_RATIO
  },
  {
    name: "Square71x71Logo.scale-200.png",
    width: 142,
    height: 142,
    artworkRatio: TILE_ARTWORK_RATIO
  },
  {
    name: "Square150x150Logo.png",
    width: 150,
    height: 150,
    artworkRatio: TILE_ARTWORK_RATIO
  },
  {
    name: "Wide310x150Logo.png",
    width: 310,
    height: 150,
    artworkRatio: TILE_ARTWORK_RATIO
  }
];

/** Writes the whole set into `directory`, and answers with what it wrote. */
export function writeAssets(directory) {
  mkdirSync(directory, { recursive: true });
  const source = readLogo(LOGO_ICO);

  return IMAGES.map(({ name, width, height, artworkRatio }) => {
    writeFileSync(
      join(directory, name), encodePng(
        renderLogo({
          source,
          width,
          height,
          artworkRatio
        })
      )
    );

    return name;
  });
}
