/**
 * Preloaded into the real app through NODE_OPTIONS: every `reg.exe` call is moved under the throwaway
 * `HKCU\<CYBER_JOURNEYS_TEST_REGISTRY_PREFIX>` subtree; a call that cannot be moved there is refused
 */
import childProcess from "node:child_process";
import type { ExecFileSyncOptions } from "node:child_process";
import { syncBuiltinESMExports } from "node:module";

const PREFIX = process.env["CYBER_JOURNEYS_TEST_REGISTRY_PREFIX"] ?? "";
const HIVE = "HKCU\\";
const SANDBOX_ROOT = "Software\\CyberJourneys";
const REGISTRY_TOOL = "reg.exe";
const TARGET_ARGUMENT = 1;
const original = childProcess.execFileSync;

// eslint-disable-next-line no-restricted-syntax -- it replaces execFileSync, whose signature is fixed
function guardedExecFileSync(file: string, args: readonly string[] = [], options?: ExecFileSyncOptions) {
  const isRegistry = file.toLowerCase() === REGISTRY_TOOL;
  if (!isRegistry) {
    return original(file, args, options);
  }

  const target = String(args[TARGET_ARGUMENT] ?? "");
  const isMovable = PREFIX.startsWith(SANDBOX_ROOT) && target.startsWith(HIVE);
  if (!isMovable) {
    throw new Error(`registry call refused outside the sandbox: ${target}`);
  }

  const moved = `${HIVE}${PREFIX}${target.slice(HIVE.length)}`;
  return original(file, [args[0] ?? "", moved, ...args.slice(2)], options);
}

Object.defineProperty(childProcess, "execFileSync", { value: guardedExecFileSync });
syncBuiltinESMExports();
