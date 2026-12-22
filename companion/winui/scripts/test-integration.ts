import { spawnSync } from "node:child_process";
import path from "node:path";

// `bun run test:integration`: the tray menu and the picker against real ports in a
// sandbox (a temp folder and a throwaway HKCU subtree); needs a desktop session

const PROJECT_ROOT = path.join(import.meta.dirname, "..");
const SUITES = [
  "test/integration/tray-menu.test.ts",
  "test/integration/picker.test.ts",
  "test/integration/standalone-launcher.test.ts"
];

const result = spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", "--test", ...SUITES], {
  cwd: PROJECT_ROOT,
  stdio: "inherit"
});
process.exitCode = result.status ?? 1;
