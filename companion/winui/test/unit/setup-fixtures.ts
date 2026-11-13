import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import type { IDENTITY } from "../../src/core/identity.ts";
import type { Registry } from "../../src/setup/registry.ts";

export const TEST_IDENTITY: typeof IDENTITY = {
  appName: "cyber-journeys",
  displayName: "Cyber Journeys",
  hostName: "com.avi12.cyber_journeys",
  hostAlias: "cyber-journeys-host.exe",
  appDataFolder: "Cyber Journeys",
  hostFolder: "host",
  authorUrl: "https://avi12.com",
  version: "1.2.3",
  extensionId: "abcdefghijklmnopabcdefghijklmnop",
  isStoreBuild: false,
  variant: "store",
  updateFeedUrl: ""
};

export function createMemoryRegistry() {
  const defaults = new Map<string, string>();
  const values = new Map<string, string>();
  const calls: string[] = [];
  function valueId({ key, name }: { key: string; name: string }) {
    return `${key}\n${name}`;
  }

  const registry: Registry = {
    readDefault: key => defaults.get(key),
    setDefault(key, value) {
      calls.push(`setDefault ${key}`);
      defaults.set(key, value);
    },
    deleteKey(key) {
      calls.push(`deleteKey ${key}`);
      defaults.delete(key);
    },
    readValue: (key, name) =>
      values.get(
        valueId({
          key,
          name
        })
      ),
    setValue(key, name, value) {
      calls.push(`setValue ${key} ${name}`);
      values.set(
        valueId({
          key,
          name
        }),
        value
      );
    },
    deleteValue(key, name) {
      calls.push(`deleteValue ${key} ${name}`);
      values.delete(
        valueId({
          key,
          name
        })
      );
    }
  };
  return {
    registry,
    calls,
    defaults,
    values
  };
}

export function createSandbox() {
  const root = mkdtempSync(join(tmpdir(), "cyber-setup-"));
  const localAppData = join(root, "Local");
  function writeFile({ path, content }: { path: string; content: string }) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
  }

  return {
    root,
    localAppData,
    env: {
      LOCALAPPDATA: localAppData
    },
    writeFile,
    cleanup() {
      rmSync(root, {
        recursive: true,
        force: true
      });
    }
  };
}
