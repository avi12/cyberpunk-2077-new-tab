import path from "node:path";

import { buildApp } from "winui-svelte/vite";

// `pnpm build`: the production bundle, one self-contained file per thread:
// main.js is every command, picker-worker.js is the thread the picker runs on

const PROJECT_ROOT = path.join(import.meta.dirname, "..");

const written = await buildApp({
  root: PROJECT_ROOT,
  entries: {
    main: path.join(PROJECT_ROOT, "src", "main.ts"),
    "picker-worker": path.join(PROJECT_ROOT, "src", "app", "picker-worker.ts")
  },
  outDirectory: path.join(PROJECT_ROOT, "dist-app")
});
process.stdout.write(`${written.join("\n")}\n`);
