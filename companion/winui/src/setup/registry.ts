import { execFileSync } from "node:child_process";

const REGISTRY_TIMEOUT_MILLISECONDS = 10_000;
const HIVE = "HKCU";
const COLUMN_GAP = "\\s{4}";
const STRING_TYPES = "REG_(?:EXPAND_)?SZ";
const LINE_END = "([^\\r\\n]*)";
const UNSET_DEFAULT = "(value not set)";

/**
 * The slice of `HKCU` the setup layer needs; every key is a path below `HKCU`
 * and a missing key or value reads as `undefined`
 */
export interface Registry {
  readDefault(key: string): string | undefined;
  setDefault(key: string, value: string): void;
  deleteKey(key: string): void;
  readValue(key: string, name: string): string | undefined;
  setValue(key: string, name: string, value: string): void;
  deleteValue(key: string, name: string): void;
}

export type RegistryRunner = (args: string[]) => string;

function runRegistryTool(args: string[]) {
  return execFileSync("reg.exe", args, {
    encoding: "utf8",
    timeout: REGISTRY_TIMEOUT_MILLISECONDS,
    windowsHide: true,
    stdio: ["ignore", "pipe", "ignore"]
  });
}

function escapePattern(text: string) {
  return text.replaceAll(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`);
}

function tryRun({ run, args }: {
  run: RegistryRunner;
  args: string[];
}) {
  try {
    return run(args);
  } catch {
    return undefined;
  }
}

function textOf({ output, pattern }: {
  output: string | undefined;
  pattern: RegExp;
}) {
  const hasNoOutput = output === undefined;
  if (hasNoOutput) {
    return undefined;
  }

  const [, text] = pattern.exec(output) ?? [];
  return text === undefined ? undefined : text.trim();
}

/**
 * The registry through `reg.exe`, one short process per call, so no console
 * window appears and nothing native has to load; `run` is injectable so a test
 * never reaches the real registry
 */
export function createRegistry({ run = runRegistryTool }: { run?: RegistryRunner } = {}) {
  function path(key: string) {
    return `${HIVE}\\${key}`;
  }

  const defaultPattern = new RegExp(`^\\s+.*?${COLUMN_GAP}${STRING_TYPES}(?:${COLUMN_GAP}${LINE_END})?$`, "mu");

  const registry: Registry = {
    readDefault(key) {
      const output = tryRun({
        run,
        args: ["query", path(key), "/ve"]
      });
      const value = textOf({
        output,
        pattern: defaultPattern
      });
      return value === UNSET_DEFAULT ? undefined : value;
    },
    setDefault(key, value) {
      run(["add", path(key), "/ve", "/t", "REG_SZ", "/d", value, "/f"]);
    },
    deleteKey(key) {
      tryRun({
        run,
        args: ["delete", path(key), "/f"]
      });
    },
    readValue(key, name) {
      const output = tryRun({
        run,
        args: ["query", path(key), "/v", name]
      });
      const pattern = new RegExp(
        `^\\s+${escapePattern(name)}${COLUMN_GAP}${STRING_TYPES}(?:${COLUMN_GAP}${LINE_END})?$`,
        "imu"
      );
      return textOf({
        output,
        pattern
      });
    },
    setValue(key, name, value) {
      run(["add", path(key), "/v", name, "/t", "REG_SZ", "/d", value, "/f"]);
    },
    deleteValue(key, name) {
      tryRun({
        run,
        args: ["delete", path(key), "/v", name, "/f"]
      });
    }
  };
  return registry;
}
