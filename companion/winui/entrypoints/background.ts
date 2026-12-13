import path from "node:path";

import { defineBackground } from "winui-svelte/entrypoints";

import { runProgram } from "#src/app/run-program.ts";

export default defineBackground({
  async main({ args }) {
    process.exitCode = await runProgram({
      args,
      directory: path.join(import.meta.dirname, "..", "src")
    });
  }
});
