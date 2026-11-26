// Keeps WXT and Vite loaded between Firefox rebuilds: a cold build spends seconds starting Node and
// loading them before it bundles anything.
//
// Usage (by the dev server): `node tools/assets/build-worker.mjs <browser>`

import process from "node:process";

import { build } from "wxt";

import { buildHotGraph } from "./hot-graph.mjs";
import { serveRequests } from "./json-lines.mjs";
import { plantHotEntry, plantReloadClient } from "./reload-client.mjs";

const [browser] = process.argv.slice(2);

await serveRequests({
  async build() {
    await build({ browser });
  },
  /* A page that cannot take swaps still reloads, so a hot graph that fails to build is not fatal. */
  async prepareOutput({ outputDirectory, reloadPort }) {
    plantReloadClient({
      outputDirectory,
      reloadPort
    });
    const isBuilt = await buildHotGraph({ outputDirectory })
      .then(() => true)
      .catch(error => {
        console.error(`[dev] the hot graph would not build: ${error.message.split("\n")[0]}`);

        return false;
      });

    return (
      isBuilt &&
      plantHotEntry({
        outputDirectory
      })
    );
  },
  /* On a compile error Vite writes nothing, so the page keeps running the last graph that worked. */
  async refreshHotGraph({ outputDirectory }) {
    await buildHotGraph({ outputDirectory });
  }
});
process.exit(0);
