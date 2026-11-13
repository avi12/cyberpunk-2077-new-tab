import path from "node:path";

import { launchPickerWindow } from "../../../src/window/picker-launch.ts";

launchPickerWindow({
  workerPath: path.join(import.meta.dirname, "window.js"),
  iconPath: process.env["PICKER_ICON"] ?? ""
});
