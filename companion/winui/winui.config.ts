import path from "node:path";

import { defineConfig } from "winui-svelte/config";

const PROJECT_ROOT = import.meta.dirname;

export default defineConfig({
  manifest: {
    name: "Cyber Journeys",
    description: "Cyber Journeys, the Edge companion of the Cyberpunk 2077 new tab"
  },
  build: {
    entries: {
      "picker-worker": path.join(PROJECT_ROOT, "src", "app", "picker-worker.ts")
    },
    outDirectory: "dist-app"
  }
});
