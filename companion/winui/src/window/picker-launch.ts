import { Worker } from "node:worker_threads";
import { initWindowsAppSdk } from "winui-svelte/bootstrap";

const PICKER_PACKAGED_ENV = "CYBER_JOURNEYS_PACKAGED";

export function launchPickerWindow({ workerPath, iconPath }: {
  workerPath: string;
  iconPath: string;
}) {
  const isPackaged = process.env[PICKER_PACKAGED_ENV] === "1";
  if (!isPackaged) {
    initWindowsAppSdk();
  }

  const worker = new Worker(workerPath, {
    workerData: {
      iconPath
    }
  });
  worker.on("error", (error: Error) => {
    process.stderr.write(`${error.stack ?? String(error)}\n`);
    process.exitCode = 1;
  });
  worker.on("exit", code => process.exit(process.exitCode ?? code));
  return worker;
}
