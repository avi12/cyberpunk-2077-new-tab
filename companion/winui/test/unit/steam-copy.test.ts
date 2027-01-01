import assert from "node:assert/strict";
import * as nodeFs from "node:fs";
import { existsSync, readdirSync, writeFileSync } from "node:fs";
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
  writeFile(join(library, "runtime", "node.dll"), "dll");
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
    scratchRoot: join(installRoot, "snapshot"),
    executablePath,
    memory,
    started
  };
}

/** The real file system, with one call of `name` preceded or followed by what another process does meanwhile */
function interrupted({
  name,
  isInterrupted = () => true,
  before = () => undefined,
  after = () => undefined
}: {
  name: "cpSync" | "renameSync";
  isInterrupted?: (destination: string) => boolean;
  before?: () => void;
  after?: () => void;
}) {
  return {
    ...nodeFs,
    [name](...args: Parameters<typeof nodeFs.cpSync>) {
      const isNow = isInterrupted(String(args[1]));
      if (isNow) {
        before();
      }

      nodeFs[name](...args);

      if (isNow) {
        after();
      }
    }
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

test("a second copy that starts and dies while the first is made takes nothing from it", () => {
  const { options, copyDirectory, scratchRoot } = setup();
  function copyAndDie() {
    const dying = interrupted({
      name: "cpSync",
      before() {
        throw new Error("EBUSY");
      }
    });
    assert.throws(
      () =>
        registerSteamCopy({
          ...options,
          fs: dying
        }),
      { message: "EBUSY" }
    );
  }
  registerSteamCopy({
    ...options,
    fs: interrupted({
      name: "cpSync",
      after: copyAndDie
    })
  });
  assert.ok(existsSync(join(copyDirectory, ".complete")));
  assert.ok(existsSync(join(copyDirectory, "runtime", "node.dll")));
  assert.deepEqual(readdirSync(scratchRoot), []);
});

for (const [moment, name] of [
  ["is made", "cpSync"],
  ["is moved into place", "renameSync"]
] as const) {
  test(`a copy another process finishes while this one ${moment} is the one that stays`, () => {
    const { options, copyDirectory, scratchRoot } = setup();
    const winnersFile = join(copyDirectory, "winner");
    function finishFirst() {
      registerSteamCopy(options);
      writeFileSync(winnersFile, "");
    }
    registerSteamCopy({
      ...options,
      fs: interrupted({
        name,
        isInterrupted: destination => name === "cpSync" || destination === copyDirectory,
        before: finishFirst
      })
    });
    assert.ok(existsSync(winnersFile));
    assert.ok(existsSync(join(copyDirectory, ".complete")));
    assert.deepEqual(readdirSync(scratchRoot), []);
  });
}

test("the uninstall hook leaves no copy behind", () => {
  const { options, copyDirectory } = setup();
  registerSteamCopy(options);
  removeSteamCopies(options);
  assert.equal(existsSync(copyDirectory), false);
  assert.equal(existsSync(resolveContext(options).steamLauncherRecordPath), false);
});
