import { parentPort, workerData } from "node:worker_threads";

import { runPickerWindow } from "#src/window/picker-window.ts";

import { FOCUS_WORD } from "./picker-guard.ts";
import { createPickerPorts } from "./ports.ts";

const focusRequests = {
  subscribe(onRequest: () => void) {
    function listen(message: unknown) {
      const isFocusMessage = message === FOCUS_WORD;
      if (isFocusMessage) {
        onRequest();
      }
    }

    parentPort?.on("message", listen);
    return () => parentPort?.off("message", listen);
  }
};

await runPickerWindow({
  createPorts: () => createPickerPorts(focusRequests),
  iconPath: String(workerData.iconPath)
});
process.exit(0);
