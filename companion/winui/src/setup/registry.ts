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

/**
 * The registry through `reg.exe`, one short process per call, so no console
 * window appears and nothing native has to load; `run` is injectable so a test
 * never reaches the real registry
 */
export function createRegistry({ run = runRegistryTool }: { run?: (args: string[]) => string } = {}) {
  function path(key: string) {
    return `${HIVE}\\${key}`;
  }

  function tryRun(args: string[]) {
    try {
      return run(args);
    } catch {
      return "";
    }
  }

  const defaultPattern = new RegExp(`^\\s+.*?${COLUMN_GAP}${STRING_TYPES}(?:${COLUMN_GAP}${LINE_END})?$`, "mu");

  return {
    readDefault(key) {
      const value = defaultPattern.exec(tryRun(["query", path(key), "/ve"]))?.[1]?.trim();
      return value === UNSET_DEFAULT ? undefined : value;
    },
    setDefault(key, value) {
      run(["add", path(key), "/ve", "/t", "REG_SZ", "/d", value, "/f"]);
    },
    deleteKey(key) {
      tryRun(["delete", path(key), "/f"]);
    },
    readValue(key, name) {
      const pattern = new RegExp(
        `^\\s+${escapePattern(name)}${COLUMN_GAP}${STRING_TYPES}(?:${COLUMN_GAP}${LINE_END})?$`,
        "imu"
      );
      return pattern.exec(tryRun(["query", path(key), "/v", name]))?.[1]?.trim();
    },
    setValue(key, name, value) {
      run(["add", path(key), "/v", name, "/t", "REG_SZ", "/d", value, "/f"]);
    },
    deleteValue(key, name) {
      tryRun(["delete", path(key), "/v", name, "/f"]);
    }
  } satisfies Registry;
}
