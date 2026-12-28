import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { isOrigin } from "#src/setup/host-manifest.ts";
import { perform, readInstall, tryPerform } from "#src/setup/install.ts";
import { isHandingOver } from "#src/setup/runtime.ts";

import { createSandbox, EDGE_KEY, TEST_IDENTITY } from "./setup-fixtures.ts";

const PACKAGED_EXECUTABLE = String.raw`C:\Program Files\WindowsApps\Avi.CyberJourneys_1.2.3_x64\cyber-journeys.exe`;

function setup(executable: "plain" | "packaged" | "copy" = "plain") {
  const sandbox = createSandbox();
  const { installRoot, localAppData, root, setupOptions } = sandbox;
  const manifestPath = join(installRoot, "host", "com.avi12.cyber_journeys.json");
  const plainExecutable = join(root, "bin", "cyber-journeys.exe");
  const executables = {
    plain: plainExecutable,
    packaged: PACKAGED_EXECUTABLE,
    copy: join(installRoot, "app", "1.2.3", "cyber-journeys.exe")
  };
  return {
    ...sandbox,
    manifestPath,
    readManifest: () => JSON.parse(readFileSync(manifestPath, "utf8")),
    aliasPath: join(localAppData, "Microsoft", "WindowsApps", "cyber-journeys-host.exe"),
    plainExecutable,
    options: {
      ...setupOptions,
      executablePath: executables[executable]
    }
  };
}

test("SU-1 install writes the manifest, then the Edge key default value pointing at it", () => {
  const { memory, manifestPath, options } = setup();
  perform(options);
  assert.ok(existsSync(manifestPath));
  assert.equal(memory.defaults.get(EDGE_KEY), manifestPath);
  assert.deepEqual(memory.calls, [`setDefault ${EDGE_KEY}`]);
});

test("SU-2 the host entry is the running executable when unpackaged", () => {
  const { plainExecutable, readManifest, options } = setup();
  perform(options);
  assert.equal(readManifest().path, plainExecutable);
});

test("SU-3 the host entry is the WindowsApps alias when packaged", () => {
  const { aliasPath, readManifest, options } = setup("packaged");
  perform(options);
  assert.equal(readManifest().path, aliasPath);
});

test("SU-4 IsPackaged is true inside WindowsApps, case-insensitively, or in the app copy", () => {
  assert.equal(readInstall(setup("packaged").options).isPackaged, true);
  assert.equal(
    readInstall({
      ...setup().options,
      executablePath: String.raw`D:\X\WINDOWSAPPS\a.exe`
    }).isPackaged,
    true
  );
  assert.equal(readInstall(setup("copy").options).isPackaged, true);
  assert.equal(readInstall(setup().options).isPackaged, false);
});

test("SU-5 IsInsidePackage is only the WindowsApps test, distinct from IsPackaged", () => {
  assert.equal(isHandingOver(setup("packaged").options), true);
  const copy = setup("copy").options;
  assert.equal(isHandingOver(copy), false);
  assert.equal(readInstall(copy).isPackaged, true);
  assert.equal(isHandingOver(setup().options), false);
});

test("SU-6 installed needs the registered path to equal the manifest path", () => {
  const { memory, plainExecutable, writeFile, options } = setup();
  writeFile(plainExecutable);
  perform(options);
  assert.equal(readInstall(options).isInstalled, true);
  memory.defaults.set(EDGE_KEY, String.raw`C:\other\manifest.json`);
  assert.equal(readInstall(options).isInstalled, false);
});

test("SU-7 installed needs a host entry that exists", () => {
  const { plainExecutable, writeFile, options } = setup();
  perform(options);
  assert.equal(readInstall(options).isInstalled, false);
  writeFile(plainExecutable);
  assert.equal(readInstall(options).isInstalled, true);
});

test("SU-8 describe says connected, nothing registered, or where Edge points", () => {
  const { memory, plainExecutable, writeFile, options } = setup();
  assert.equal(readInstall(options).describe(), "not connected to Edge - nothing is registered");
  writeFile(plainExecutable);
  perform(options);
  assert.equal(readInstall(options).describe(), "connected to Edge");
  memory.defaults.set(EDGE_KEY, "C:\\x.json");
  assert.equal(readInstall(options).describe(), "not connected to Edge - Edge points at C:\\x.json");
});

test("SU-9 tryPerform answers ok with the host entry", () => {
  const { plainExecutable, options } = setup();
  assert.deepEqual(tryPerform(options), {
    ok: true,
    detail: plainExecutable
  });
});

test("SU-10 tryPerform never throws, it says the error", () => {
  const { options } = setup();
  const failing = {
    ...options,
    registry: {
      ...options.registry,
      setDefault() {
        throw new Error("access denied");
      }
    }
  };
  assert.deepEqual(tryPerform(failing), {
    ok: false,
    detail: "access denied"
  });
});

test("SU-13 install reads back the state it wrote", () => {
  const { manifestPath, options } = setup();
  const state = perform(options);
  assert.equal(state.manifestPath, manifestPath);
  assert.equal(state.registeredManifestPath, manifestPath);
  assert.equal(state.extensionId, TEST_IDENTITY.extensionId);
});

test("SU-14 the origin prefix is what the host argument is recognised by", () => {
  assert.equal(isOrigin("chrome-extension://abc/"), true);
  assert.equal(isOrigin("host"), false);
});

test("HM-1 HM-2 HM-3 the manifest is the exact document with members in order and a trailing newline", () => {
  const { manifestPath, plainExecutable, options } = setup();
  perform(options);
  const expected = `${JSON.stringify(
    {
      name: "com.avi12.cyber_journeys",
      description: "Reads Edge's local Copilot Journeys and tips for the Cyberpunk 2077 new tab",
      path: plainExecutable,
      type: "stdio",
      allowed_origins: [`chrome-extension://${TEST_IDENTITY.extensionId}/`]
    },
    null,
    2
  )}\n`;
  assert.equal(readFileSync(manifestPath, "utf8"), expected);
});

test("HM-4 the manifest is UTF-8 without a byte order mark", () => {
  const { manifestPath, options } = setup();
  perform(options);
  const [first] = readFileSync(manifestPath);
  assert.equal(first, "{".charCodeAt(0));
});

test("HM-5 extra extension ids add origins after the build's own", () => {
  const { readManifest, options } = setup();
  perform({
    ...options,
    extraExtensionIds: ["devid1", "devid2"]
  });
  assert.deepEqual(readManifest().allowed_origins, [
    `chrome-extension://${TEST_IDENTITY.extensionId}/`,
    "chrome-extension://devid1/",
    "chrome-extension://devid2/"
  ]);
});

test("HM-6 a missing or broken manifest names no host entry", () => {
  const { manifestPath, writeFile, options } = setup();
  assert.equal(readInstall(options).hostEntry, "");
  for (const content of ["not json", '{"path":5}']) {
    writeFile(manifestPath, content);
    assert.equal(readInstall(options).hostEntry, "");
  }
});
