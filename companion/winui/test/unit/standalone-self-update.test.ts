import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, test } from "node:test";

import { loadIdentity, readVariant } from "../../src/core/identity.ts";
import { LAUNCHER_FILE_NAME, STORE_PACKAGE, VARIANT, VARIANT_FILE_NAME } from "../../src/core/variants.ts";
import { launcherPath, resolveContext } from "../../src/setup/context.ts";
import { perform } from "../../src/setup/install.ts";
import { selfUpdateSource } from "../../src/setup/self-update.ts";
import { createMemoryRegistry, createSandbox, TEST_IDENTITY } from "./setup-fixtures.ts";

const FEED_URL = "https://updates.example/token/journeys/releases.json";
const STANDALONE_IDENTITY = {
  ...TEST_IDENTITY,
  variant: VARIANT.standalone,
  updateFeedUrl: FEED_URL
};

const cleanups: (() => void)[] = [];

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) {
    cleanup();
  }
});

function installRoot() {
  const sandbox = createSandbox();
  cleanups.push(() => sandbox.cleanup());
  const root = join(sandbox.localAppData, "Cyber Journeys");
  const rootLauncher = join(root, LAUNCHER_FILE_NAME);
  const versionLauncher = join(root, "app-1.2.3", LAUNCHER_FILE_NAME);
  for (const file of [rootLauncher, versionLauncher]) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, "");
  }

  return {
    sandbox,
    root,
    rootLauncher,
    versionLauncher
  };
}

describe("the standalone variant is a per-user install that updates itself", () => {
  test("SU-1 the identity carries its variant and the feed the build wrote, and the Store alias only for the Store", () => {
    assert.equal(loadIdentity().variant, VARIANT.store);
    assert.equal(loadIdentity({ variant: VARIANT.standalone }).variant, VARIANT.standalone);
    assert.equal(
      loadIdentity({
        override: {
          updateFeedUrl: FEED_URL
        }
      }).updateFeedUrl,
      FEED_URL
    );
    assert.equal(loadIdentity().updateFeedUrl, "");
    assert.equal(loadIdentity().hostAlias, STORE_PACKAGE.hostAlias);
  });

  test("SU-2 the variant is the one the build wrote beside the launcher, and the store's without it", () => {
    const directory = mkdtempSync(join(tmpdir(), "cyber-variant-"));
    cleanups.push(() =>
      rmSync(directory, {
        recursive: true,
        force: true
      })
    );
    assert.equal(readVariant({ WINUI_SVELTE_APP_DIR: directory }), VARIANT.store);
    assert.equal(readVariant({}), VARIANT.store);
    writeFileSync(join(directory, VARIANT_FILE_NAME), '{"variant":"standalone"}');
    assert.equal(readVariant({ WINUI_SVELTE_APP_DIR: directory }), VARIANT.standalone);
  });

  test("SU-3 only a standalone build with a feed updates itself, from the install root", () => {
    const { sandbox } = installRoot();
    assert.deepEqual(
      selfUpdateSource({
        identity: STANDALONE_IDENTITY,
        env: sandbox.env
      }),
      {
        root: join(sandbox.localAppData, "Cyber Journeys"),
        feedUrl: FEED_URL,
        executable: LAUNCHER_FILE_NAME,
        launcher: join(sandbox.localAppData, "Cyber Journeys", LAUNCHER_FILE_NAME)
      }
    );
    assert.equal(selfUpdateSource({ identity: TEST_IDENTITY }), undefined);
    assert.equal(
      selfUpdateSource({
        identity: {
          variant: VARIANT.standalone,
          updateFeedUrl: ""
        }
      }),
      undefined
    );
  });

  test("SU-4 the install root the launcher names makes its own launcher the app's, which never moves", () => {
    const { root, rootLauncher, versionLauncher } = installRoot();
    assert.equal(
      launcherPath({
        CYBER_JOURNEYS_LAUNCHER: versionLauncher,
        WINUI_SVELTE_INSTALL_ROOT: root
      }),
      rootLauncher
    );
  });

  test("SU-5 with no root launcher in the install root, or no install root, the launcher stays itself", () => {
    const { root, rootLauncher, versionLauncher } = installRoot();
    assert.equal(launcherPath({ CYBER_JOURNEYS_LAUNCHER: versionLauncher }), versionLauncher);
    rmSync(rootLauncher);
    assert.equal(
      launcherPath({
        CYBER_JOURNEYS_LAUNCHER: versionLauncher,
        WINUI_SVELTE_INSTALL_ROOT: root
      }),
      versionLauncher
    );
  });

  test("SU-6 a version folder is not the Store hand-over copy: Windows owns no switch and nothing is packaged", () => {
    const { sandbox, versionLauncher } = installRoot();
    const context = resolveContext({
      env: sandbox.env,
      identity: STANDALONE_IDENTITY,
      executablePath: versionLauncher
    });
    assert.equal(context.isPackaged, false);
  });

  test("SU-7 install writes the root launcher as the host, so an update never changes Edge's entry", () => {
    const { sandbox, root, rootLauncher, versionLauncher } = installRoot();
    const state = perform({
      env: {
        ...sandbox.env,
        CYBER_JOURNEYS_LAUNCHER: versionLauncher,
        WINUI_SVELTE_INSTALL_ROOT: root
      },
      registry: createMemoryRegistry().registry,
      identity: STANDALONE_IDENTITY
    });
    assert.equal(state.hostEntry, rootLauncher);
    assert.equal(JSON.parse(readFileSync(state.manifestPath, "utf8")).path, rootLauncher);
    assert.equal(state.isInstalled, true);
  });
});
