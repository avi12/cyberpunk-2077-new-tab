import { createHandlers } from "./app/handlers.ts";
import { createAppReport } from "./app/report.ts";
import { dispatch } from "./cli/dispatch.ts";
import { IDENTITY } from "./core/identity.ts";
import { writeLog } from "./core/log.ts";
import { isOrigin } from "./setup/host-manifest.ts";
import path from "node:path";

const ICON_PATH = path.join(import.meta.dirname, "..", "assets", "companion.ico");
const WORKER_PATH = path.join(import.meta.dirname, "picker-worker.js");
const FIRST_ARGUMENT = 2;

const { report, settled } = createAppReport();
const EXIT_CODE = await dispatch({
  args: process.argv.slice(FIRST_ARGUMENT),
  handlers: createHandlers({
    output: report,
    iconPath: ICON_PATH,
    workerPath: WORKER_PATH
  }),
  report,
  appName: IDENTITY.appName,
  log: message => writeLog(message),
  isOrigin
});
await settled();
process.exitCode = EXIT_CODE;
process.stdout.write("", () => process.exit(EXIT_CODE));
