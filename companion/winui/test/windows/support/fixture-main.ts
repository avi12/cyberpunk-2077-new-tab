import { launchPickerWindow } from "../../../src/window/picker-launch.ts";
import path from "node:path";

launchPickerWindow({
  workerPath: path.join(import.meta.dirname, "window.js"),
  iconPath: process.env["PICKER_ICON"] ?? ""
});
