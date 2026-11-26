/**
 * Written into the build output, never `src/`, so no production build can carry it: an
 * `EventSource` to the dev server's reload channel that is told to `reload` or `swap` one module.
 */

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { HOT_CLIENT_PATH, HOT_REGISTRY } from "./hot-graph.mjs";

const CLIENT_FILE = "dev-reload.js";
const PAGE_FILE = "newtab.html";
const HEAD_CLOSE = "</head>";
const CLIENT_TAG = `<script src="/${CLIENT_FILE}"></script>`;

/** Rewritten in place rather than adding a tag, so two entries never mount into the same `#app`. */
const PAGE_ENTRY = /(<script type="module"[^>]*\ssrc=")[^"]+(")/;

/** An external file, because the extension page's `script-src 'self'` forbids inline scripts. */
function clientSource(reloadPort) {
  return `/* Written by tools/assets/reload-client.mjs into the build output. Never in src/, so it cannot ship. */
const channel = new EventSource("http://127.0.0.1:${reloadPort}");

channel.addEventListener("reload", () => location.reload());

channel.addEventListener("swap", async e => {
  const isSwapped = await globalThis.${HOT_REGISTRY}?.applyChange(e.data).catch(() => false);
  if (!isSwapped) {
    location.reload();
  }
});
`;
}

export function plantReloadClient({ outputDirectory, reloadPort }) {
  writeFileSync(join(outputDirectory, CLIENT_FILE), clientSource(reloadPort));

  const pagePath = join(outputDirectory, PAGE_FILE);
  const page = readFileSync(pagePath, "utf8");
  if (page.includes(CLIENT_TAG)) {
    return;
  }

  writeFileSync(pagePath, page.replace(HEAD_CLOSE, `  ${CLIENT_TAG}\n  ${HEAD_CLOSE}`));
}

export function plantHotEntry({ outputDirectory }) {
  const pagePath = join(outputDirectory, PAGE_FILE);
  const page = readFileSync(pagePath, "utf8");
  if (!PAGE_ENTRY.test(page)) {
    return false;
  }

  writeFileSync(pagePath, page.replace(PAGE_ENTRY, `$1/${HOT_CLIENT_PATH}$2`));

  return true;
}
