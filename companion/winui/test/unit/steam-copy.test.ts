import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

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
import { createSandbox, TEST_IDENTITY } from "#test/unit/setup-fixtures.ts";

function setup() {
  const { installRoot, memory, root, setupOptions, writeFile } = createSandbox();
  const library = join(root, "steamapps", "common", "Cyber Journeys");
  const executablePath = join(library, "cyber-journeys.exe");
  writeFile(executablePath, "exe");
  writeFile(join(library, REDIST_FOLDER, "installer.exe"), "redist");
  writeFile(join(library, IDENTITY_FILE_NAME), JSON.stringify({ version: "2.0.0" }));
  const started: string[] = [];
  const options = {
    ...setupOptions,
    identity: {
      ...TEST_IDENTITY,
      variant: VARIANT.STEAM
    },
    executablePath,
    startDetached: ({ file }: { file: string }) => started.push(file),
    log: () => undefined
  };
  const copyDirectory = join(installRoot, "app", "1.2.3");
  return {
    options,
    copyOptions: {
      ...options,
      executablePath: join(copyDirectory, "cyber-journeys.exe")
    },
    copyDirectory,
    executablePath,
    memory,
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
  const { options, copyOptions, executablePath, memory, started } = setup();
  registerSteamCopy(options);
  setStartWithWindows({
    isEnabled: true,
    options: copyOptions
  });
  assert.deepEqual([...memory.values.values()], [`"${executablePath}" tray`]);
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
