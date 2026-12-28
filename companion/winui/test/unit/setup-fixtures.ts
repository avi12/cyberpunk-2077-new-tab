import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { PassThrough } from "node:stream";

import type { IDENTITY } from "#src/core/identity.ts";
import { VARIANT } from "#src/core/variants.ts";
import type { HostCommand, HostProcess } from "#src/setup/registered-host.ts";
import type { Registry } from "#src/setup/registry.ts";

import { createTemporaryDirectory } from "./cleanup.ts";

export const EDGE_KEY = String.raw`Software\Microsoft\Edge\NativeMessagingHosts\com.avi12.cyber_journeys`;
export const RUN_KEY = String.raw`Software\Microsoft\Windows\CurrentVersion\Run`;
export const FEED_URL = "https://updates.example/token/journeys/releases.json";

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

export const STANDALONE_IDENTITY = {
  ...TEST_IDENTITY,
  variant: VARIANT.STANDALONE,
  updateFeedUrl: FEED_URL
};

export function createMemoryRegistry() {
  const defaults = new Map<string, string>();
  const values = new Map<string, string>();
  const calls: string[] = [];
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
    readValue: (key, name) => values.get(`${key}\n${name}`),
    setValue(key, name, value) {
      calls.push(`setValue ${key} ${name}`);
      values.set(`${key}\n${name}`, value);
    },
    deleteValue(key, name) {
      calls.push(`deleteValue ${key} ${name}`);
      values.delete(`${key}\n${name}`);
    }
  };
  return {
    registry,
    calls,
    defaults,
    values
  };
}

/** A host that answers whatever it is sent with `answer`, or never */
export function fakeHost(answer?: Buffer) {
  const commands: HostCommand[] = [];
  const written: Buffer[] = [];
  const state = { isKilled: false };
  function spawnHost(command: HostCommand) {
    commands.push(command);
    const stdin = new PassThrough();
    const stdout = new PassThrough();
    stdin.on("data", (chunk: Buffer) => {
      written.push(chunk);

      if (answer) {
        stdout.write(answer);
      }
    });
    const host: HostProcess = {
      stdin,
      stdout,
      kill() {
        state.isKilled = true;
        stdout.end();
        return true;
      },
      once: () => host
    };
    return host;
  }
  return {
    spawnHost,
    commands,
    written,
    state
  };
}

/** A temp folder with a fake local app data and a registry in memory, and the setup options that stay inside both */
export function createSandbox() {
  const root = createTemporaryDirectory("cyber-setup-");
  const localAppData = join(root, "Local");
  const env = { LOCALAPPDATA: localAppData };
  const memory = createMemoryRegistry();
  return {
    root,
    localAppData,
    installRoot: join(localAppData, "Cyber Journeys"),
    env,
    memory,
    setupOptions: {
      env,
      registry: memory.registry,
      identity: TEST_IDENTITY
    },
    writeFile(path: string, content = "") {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, content);
    }
  };
}
