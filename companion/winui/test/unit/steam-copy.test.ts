import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { afterEach, test } from "node:test";

import { IDENTITY_FILE_NAME, REDIST_FOLDER, VARIANT } from "#src/core/variants.ts";
import { resolveContext } from "#src/setup/context.ts";
import { readInstall } from "#src/setup/install.ts";
import {
  installedVersion,
  isHandingOver,
  registerSteamCopy,
  removeSteamCopies,
  takeOverFromPackage
} from "#src/setup/runtime.ts";
import { setStartWithWindows } from "#src/setup/startup.ts";
import { createMemoryRegistry, createSandbox, TEST_IDENTITY } from "#test/unit/setup-fixtures.ts";

const sandboxes: ReturnType<typeof createSandbox>[] = [];

afterEach(() => {
  for (const sandbox of sandboxes.splice(0)) {
    sandbox.cleanup();
  }
});

function setup() {
  const sandbox = createSandbox();
  sandboxes.push(sandbox);
  const library = join(sandbox.root, "steamapps", "common", "Cyber Journeys");
  const executablePath = join(library, "cyber-journeys.exe");
  const files = {
    [executablePath]: "exe",
    [join(library, REDIST_FOLDER, "installer.exe")]: "redist",
    [join(library, IDENTITY_FILE_NAME)]: JSON.stringify({ version: "2.0.0" })
  };
  for (const [path, content] of Object.entries(files)) {
    sandbox.writeFile({
      path,
      content
    });
  }

  const registry = createMemoryRegistry();
  const started: string[] = [];
  const options = {
    env: sandbox.env,
    identity: {
      ...TEST_IDENTITY,
      variant: VARIANT.STEAM
    },
    executablePath,
    registry: registry.registry,
    startDetached: ({ file }: { file: string }) => started.push(file),
    log: () => undefined
  };
  const copyDirectory = join(sandbox.localAppData, "Cyber Journeys", "app", "1.2.3");
  const copyOptions = {
    ...options,
    executablePath: join(copyDirectory, "cyber-journeys.exe")
  };
  return {
    options,
    copyOptions,
    copyDirectory,
    executablePath,
    registry,
    started
  };
}

test("the install hook copies out without the redistributables and points Edge at the copy", () => {
  const { options, copyOptions, copyDirectory } = setup();
  assert.equal(isHandingOver(options), true);
  assert.equal(registerSteamCopy(options), copyOptions.executablePath);
  assert.equal(existsSync(join(copyDirectory, REDIST_FOLDER)), false);
  assert.equal(readInstall(copyOptions).hostEntry, copyOptions.executablePath);
  assert.equal(isHandingOver(copyOptions), false);
  assert.equal(resolveContext(copyOptions).isPackaged, false);
});

test("a copy starts at login through the library, and hands back to it after an update", async () => {
  const { options, copyOptions, executablePath, registry, started } = setup();
  registerSteamCopy(options);
  setStartWithWindows({
    isEnabled: true,
    options: copyOptions
  });
  assert.deepEqual([...registry.values.values()], [`"${executablePath}" tray`]);
  assert.equal(await installedVersion(copyOptions), "2.0.0");
  takeOverFromPackage(copyOptions);
  assert.deepEqual(started, [executablePath]);
});

test("the uninstall hook leaves no copy behind", () => {
  const { options, copyDirectory } = setup();
  registerSteamCopy(options);
  removeSteamCopies(options);
  assert.equal(existsSync(copyDirectory), false);
  assert.equal(existsSync(resolveContext(options).steamLauncherRecordPath), false);
});
