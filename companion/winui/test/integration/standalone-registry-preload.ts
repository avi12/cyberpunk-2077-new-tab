/**
 * Preloaded into the real app through NODE_OPTIONS: every `reg.exe` call is moved under the throwaway
 * `HKCU\<CYBER_JOURNEYS_TEST_REGISTRY_PREFIX>` subtree; a call that cannot be moved there is refused.
 * Every pipe it connects to is renamed after the same prefix, or `uninstall` would stop the real tray
 */
import childProcess from "node:child_process";
import type { ExecFileSyncOptions } from "node:child_process";
import { syncBuiltinESMExports } from "node:module";
import net from "node:net";

const PREFIX = process.env["CYBER_JOURNEYS_TEST_REGISTRY_PREFIX"] ?? "";
const HIVE = "HKCU\\";
const SANDBOX_ROOT = "Software\\CyberJourneys";
const REGISTRY_TOOL = "reg.exe";
const TARGET_ARGUMENT = 1;
const PIPE_PREFIX = "\\\\.\\pipe\\";
const original = childProcess.execFileSync;
const originalConnect = net.connect;

function guardedExecFileSync(
  ...[file, args = [], options]: [file: string, args?: readonly string[], options?: ExecFileSyncOptions]
) {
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

/** The app only ever connects by path, and a path that is not a pipe is refused */
function guardedConnect(pipeName: string) {
  const isPipe = typeof pipeName === "string" && pipeName.startsWith(PIPE_PREFIX);
  if (!isPipe) {
    throw new Error(`connection refused outside the sandbox: ${String(pipeName)}`);
  }

  return originalConnect(`${PIPE_PREFIX}${PREFIX.replaceAll("\\", ".")}${pipeName.slice(PIPE_PREFIX.length)}`);
}

Object.defineProperty(net, "connect", { value: guardedConnect });
Object.defineProperty(childProcess, "execFileSync", { value: guardedExecFileSync });
syncBuiltinESMExports();
