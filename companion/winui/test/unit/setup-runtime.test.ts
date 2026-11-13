import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, test } from "node:test";

import { frame } from "../../src/core/native-message.ts";
import { resolveContext } from "../../src/setup/context.ts";
import { perform } from "../../src/setup/install.ts";
import { handOver, installedVersion, takeOverFromPackage } from "../../src/setup/runtime.ts";
import type { RuntimePresence } from "../../src/setup/runtime.ts";
import { createMemoryRegistry, createSandbox, TEST_IDENTITY } from "./setup-fixtures.ts";

const sandboxes: ReturnType<typeof createSandbox>[] = [];

afterEach(() => {
  for (const sandbox of sandboxes.splice(0)) {
    sandbox.cleanup();
  }
});

function setup() {
  const sandbox = createSandbox();
  sandboxes.push(sandbox);
  const sourceDirectory = join(sandbox.root, "Package");
  const executablePath = join(sourceDirectory, "cyber-journeys.exe");
  sandbox.writeFile({
    path: executablePath,
    content: "exe"
  });
  sandbox.writeFile({
    path: join(sourceDirectory, "lib", "runtime.dll"),
    content: "dll"
  });
  const started: {
    file: string;
    argument: string;
  }[] = [];
  const logs: string[] = [];
  const appRoot = join(sandbox.localAppData, "Cyber Journeys", "app");
  const options = {
    env: sandbox.env,
    identity: TEST_IDENTITY,
    executablePath,
    registry: createMemoryRegistry().registry,
    startDetached: (command: { file: string; argument: string }) => started.push(command),
    log: (message: string) => logs.push(message)
  };
  return {
    sandbox,
    options,
    started,
    logs,
    appRoot,
    executablePath
  };
}

function presenceFor({ version, isStopping = true }: { version: string; isStopping?: boolean }) {
  const calls: string[] = [];
  const presence: RuntimePresence = {
    ask: async () => version,
    async requestStop() {
      calls.push("requestStop");
      return isStopping;
    },
    async waitUntilRunning(isRunning) {
      calls.push(`waitUntilRunning ${isRunning}`);
      return true;
    }
  };
  return {
    presence,
    calls
  };
}

test("ID-6 hand-over copies the tree under app\\<version>, writes the marker last and starts the copy with tray", async () => {
  const { options, started, appRoot, logs } = setup();
  const { presence, calls } = presenceFor({ version: "" });
  assert.equal(
    await handOver({
      ...options,
      presence
    }),
    0
  );
  const copy = join(appRoot, "1.2.3");
  assert.equal(readFileSync(join(copy, ".complete"), "utf8"), "1.2.3");
  assert.equal(readFileSync(join(copy, "lib", "runtime.dll"), "utf8"), "dll");
  assert.deepEqual(started, [
    {
      file: join(copy, "cyber-journeys.exe"),
      argument: "tray"
    }
  ]);
  assert.deepEqual(calls, []);
  assert.deepEqual(logs, [`handing the tray over to ${join(copy, "cyber-journeys.exe")}`]);
});

test("ID-6 the same version already running does nothing", async () => {
  const { options, started, appRoot } = setup();
  assert.equal(
    await handOver({
      ...options,
      presence: presenceFor({ version: "1.2.3" }).presence
    }),
    0
  );
  assert.deepEqual(started, []);
  assert.equal(existsSync(appRoot), false);
});

test("ID-6 a half copy is deleted first and a finished copy is not rewritten", async () => {
  const { sandbox, options, appRoot } = setup();
  const half = join(appRoot, "1.2.3");
  sandbox.writeFile({
    path: join(half, "stale.bin"),
    content: "x"
  });
  await handOver({
    ...options,
    presence: presenceFor({ version: "" }).presence
  });
  assert.equal(existsSync(join(half, "stale.bin")), false);
  assert.ok(existsSync(join(half, ".complete")));
  sandbox.writeFile({
    path: join(half, "marker-check"),
    content: "kept"
  });
  await handOver({
    ...options,
    presence: presenceFor({ version: "" }).presence
  });
  assert.ok(existsSync(join(half, "marker-check")));
});

test("ID-6 an older running tray is asked to stop and waited on before the copy starts", async () => {
  const { options, started } = setup();
  const { presence, calls } = presenceFor({ version: "1.0.0" });
  await handOver({
    ...options,
    presence
  });
  assert.deepEqual(calls, ["requestStop", "waitUntilRunning false"]);
  assert.equal(started.length, 1);
});

test("ID-6 an older tray that will not stop throws and starts nothing", async () => {
  const { options, started } = setup();
  const { presence } = presenceFor({
    version: "1.0.0",
    isStopping: false
  });
  await assert.rejects(
    handOver({
      ...options,
      presence
    }),
    {
      message: "cyber-journeys 1.0.0 is running and would not stop"
    }
  );
  assert.deepEqual(started, []);
});

test("ID-6 other versions are removed after the start", async () => {
  const { sandbox, options, appRoot } = setup();
  sandbox.writeFile({
    path: join(appRoot, "0.9.0", "old.exe"),
    content: "old"
  });
  mkdirSync(join(appRoot, "0.8.0"), { recursive: true });
  await handOver({
    ...options,
    presence: presenceFor({ version: "" }).presence
  });
  assert.equal(existsSync(join(appRoot, "0.9.0")), false);
  assert.equal(existsSync(join(appRoot, "0.8.0")), false);
  assert.ok(existsSync(join(appRoot, "1.2.3")));
});

test("ID-7 takeOverFromPackage starts the alias with tray only when it exists", () => {
  const { sandbox, options, started, logs } = setup();
  takeOverFromPackage(options);
  assert.deepEqual(started, []);
  const alias = join(sandbox.localAppData, "Microsoft", "WindowsApps", "cyber-journeys-host.exe");
  sandbox.writeFile({
    path: alias,
    content: ""
  });
  takeOverFromPackage(options);
  assert.deepEqual(started, [
    {
      file: alias,
      argument: "tray"
    }
  ]);
  assert.deepEqual(logs, [`a newer build is installed - handing back to ${alias}`]);
});

test("ID-7 installedVersion asks the registered host, and is empty when nothing is registered", async () => {
  const { options } = setup();
  assert.equal(await installedVersion(options), "");
  perform(options);
  const written: Buffer[] = [];
  function spawnHost() {
    const stdin = new PassThrough();
    const stdout = new PassThrough();
    stdin.on("data", (chunk: Buffer) => {
      written.push(chunk);
      stdout.write(frame(JSON.stringify({ version: "4.5.6" })));
    });
    return {
      stdin,
      stdout,
      kill() {
        stdout.end();
        return true;
      },
      once: () => undefined
    };
  }
  assert.equal(
    await installedVersion({
      ...options,
      spawnHost
    }),
    "4.5.6"
  );
  assert.equal(Buffer.concat(written).length > 0, true);
});

test("the launcher and the install tree the package set are the executable and the tree that is copied", () => {
  const tree = String.raw`C:\Program Files\WindowsApps\p`;
  const launcher = String.raw`C:\Program Files\WindowsApps\p\cyber-journeys.exe`;
  const context = resolveContext({
    env: {
      LOCALAPPDATA: String.raw`C:\Users\x\AppData\Local`,
      CYBER_JOURNEYS_LAUNCHER: launcher,
      WINUI_SVELTE_APP_DIR: tree
    }
  });
  assert.equal(context.executablePath, launcher);
  assert.equal(context.sourceDirectory, tree);
  assert.equal(context.copyPath.endsWith("cyber-journeys.exe"), true);
  assert.equal(context.isInsidePackage, true);
});
