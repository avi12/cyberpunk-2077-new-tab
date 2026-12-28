import { Worker } from "node:worker_threads";

import { initWindowsAppSdk } from "winui-svelte/bootstrap";

export function launchPickerWindow({ workerPath, iconPath }: { workerPath: string; iconPath: string }) {
  initWindowsAppSdk();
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
