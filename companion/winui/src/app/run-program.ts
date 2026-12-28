import path from "node:path";

import { handleLifecycle } from "winui-svelte/updater";

import { dispatch } from "#src/cli/dispatch.ts";
import { IDENTITY } from "#src/core/identity.ts";
import { writeLog } from "#src/core/log.ts";
import { isOrigin } from "#src/setup/host-manifest.ts";

import { createHandlers, createLifecycleHandlers } from "./handlers.ts";
import { createAppReport } from "./report.ts";

/**
 * Runs one command of the companion and settles its output.
 *
 * @param options - The arguments after the program name, and the folder the bundle runs from (`assets` is beside it).
 * @returns The process exit code.
 */
export async function runProgram({ args, directory }: { args: readonly string[]; directory: string }) {
  const { report, settled } = createAppReport();
  const isLifecycle = await handleLifecycle({
    argv: [...args],
    handlers: createLifecycleHandlers()
  });
  const exitCode = isLifecycle
    ? 0
    : await dispatch({
        args: [...args],
        handlers: createHandlers({
          output: report,
          iconPath: path.join(directory, "..", "assets", "companion.ico"),
          workerPath: path.join(directory, "picker-worker.js")
        }),
        report,
        appName: IDENTITY.appName,
        log: message => writeLog({ message }),
        isOrigin
      });
  await settled();
  return exitCode;
}
