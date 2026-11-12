import { loadIdentity, readVariant } from "../../src/core/identity.ts";
import { VARIANT, VARIANT_FILE_NAME, VARIANTS } from "../../src/core/variants.ts";
import { perform, readInstall } from "../../src/setup/install.ts";
import { handOver, isInsidePackage, takeOverFromPackage } from "../../src/setup/runtime.ts";
import { createMemoryRegistry, createSandbox, TEST_IDENTITY } from "./setup-fixtures.ts";
import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, test } from "node:test";

const PACKAGED_LAUNCHER = String.raw`C:\Program Files\WindowsApps\avi12.CyberpunkJourneys.Standalone_1.2.3.0_x64__abc\cyber-journeys.exe`;
const STANDALONE_IDENTITY = {
  ...TEST_IDENTITY,
  hostAlias: VARIANTS.standalone.hostAlias
};

const cleanups: Array<() => void> = [];

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) {
    cleanup();
  }
});

function packagedSetup() {
  const sandbox = createSandbox();
  cleanups.push(() => sandbox.cleanup());
  const aliasPath = join(sandbox.localAppData, "Microsoft", "WindowsApps", VARIANTS.standalone.hostAlias);
  const options = {
    env: sandbox.env,
    registry: createMemoryRegistry().registry,
    identity: STANDALONE_IDENTITY,
    executablePath: PACKAGED_LAUNCHER
  };
  return {
    sandbox,
    aliasPath,
    options
  };
}

describe("the standalone variant runs packaged and picks its own alias", () => {
  test("SV-1 the identity takes the alias of its variant", () => {
    assert.equal(loadIdentity().hostAlias, "cyber-journeys-host.exe");
    assert.equal(loadIdentity({ variant: VARIANT.store }).hostAlias, "cyber-journeys-host.exe");
    assert.equal(loadIdentity({ variant: VARIANT.standalone }).hostAlias, "cyber-journeys-standalone-host.exe");
  });

  test("SV-2 the variant is the one the build wrote beside the launcher, and the store's without it", () => {
    const directory = mkdtempSync(join(tmpdir(), "cyber-variant-"));
    cleanups.push(() => rmSync(directory, {
      recursive: true,
      force: true
    }));
    assert.equal(readVariant({ CYBER_JOURNEYS_APP_DIR: directory }), VARIANT.store);
    assert.equal(readVariant({}), VARIANT.store);
    writeFileSync(join(directory, VARIANT_FILE_NAME), "{\"variant\":\"standalone\"}");
    assert.equal(readVariant({ CYBER_JOURNEYS_APP_DIR: directory }), VARIANT.standalone);
  });

  test("SV-3 inside WindowsApps it is packaged, Windows owns the startup switch, and install writes its own alias", () => {
    const { aliasPath, options } = packagedSetup();
    assert.equal(isInsidePackage(options), true);
    const state = perform(options);
    assert.equal(state.isPackaged, true);
    assert.equal(state.hostEntry, aliasPath);
    assert.equal(JSON.parse(readFileSync(state.manifestPath, "utf8")).path, aliasPath);
    assert.equal(readInstall(options).isInstalled, false, "the alias file is not there yet, so Edge would not find it");
  });

  test("SV-4 an update hands the tray back through the standalone alias, never the Store's", () => {
    const { sandbox, aliasPath, options } = packagedSetup();
    mkdirSync(join(sandbox.localAppData, "Microsoft", "WindowsApps"), { recursive: true });
    writeFileSync(aliasPath, "");
    const started: Array<{
      file: string;
      argument: string;
    }> = [];
    takeOverFromPackage({
      ...options,
      log: () => undefined,
      startDetached: command => started.push(command)
    });
    assert.deepEqual(started, [{
      file: aliasPath,
      argument: "tray"
    }]);
    assert.equal(readInstall(options).isInstalled, false);
  });

  test("SV-5 an App Installer update hands over like a Store one: copy, stop the old tray, start the copy", async () => {
    const { sandbox, options } = packagedSetup();
    const source = join(sandbox.root, "package");
    mkdirSync(source, { recursive: true });
    writeFileSync(join(source, "cyber-journeys.exe"), "");
    const events: string[] = [];
    const result = await handOver({
      ...options,
      env: {
        ...sandbox.env,
        CYBER_JOURNEYS_APP_DIR: source
      },
      log: () => undefined,
      startDetached: ({ file, argument }) => events.push(`start ${file} ${argument}`),
      presence: {
        ask: () => Promise.resolve("1.0.0"),
        requestStop() {
          events.push("stop");
          return Promise.resolve(true);
        },
        waitUntilRunning: () => Promise.resolve(true)
      }
    });
    assert.equal(result, 0);
    assert.equal(events[0], "stop");
    assert.match(events[1] ?? "", /app\\1\.2\.3\\cyber-journeys\.exe tray$/u);
  });

  test("SV-6 the licence marker is the Store's alone: this variant is a free build", () => {
    assert.equal(STANDALONE_IDENTITY.isStoreBuild, false);
    assert.equal(loadIdentity({ variant: VARIANT.standalone }).isStoreBuild, false);
  });
});
