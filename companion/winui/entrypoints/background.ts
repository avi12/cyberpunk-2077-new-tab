import path from "node:path";

import { defineBackground } from "winui-svelte/entrypoints";

import { runProgram } from "#src/app/run-program.ts";

export default defineBackground({
  async main({ args, isDev }) {
    const directory = isDev ? path.join(import.meta.dirname, "..", "src") : import.meta.dirname;
    const exitCode = await runProgram({
      args,
      directory
    });
    process.exitCode = exitCode;
    process.stdout.write("", () => process.exit(exitCode));
  }
});
