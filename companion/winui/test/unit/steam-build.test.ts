import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";

import { appBuildScript, depotBuildScript, installScript } from "#scripts/steam-files.ts";
import { readVariant } from "#src/core/identity.ts";
import { APP_DIRECTORY_ENV, VARIANT, VARIANT_FILE_NAME } from "#src/core/variants.ts";
import { selfUpdateSource } from "#src/setup/self-update.ts";
import { createSandbox } from "#test/unit/setup-fixtures.ts";

describe("steam build", () => {
  it("is read back from the variant file", () => {
    const sandbox = createSandbox();
    sandbox.writeFile({
      path: join(sandbox.root, VARIANT_FILE_NAME),
      content: JSON.stringify({ variant: VARIANT.STEAM })
    });
    assert.equal(readVariant({ [APP_DIRECTORY_ENV]: sandbox.root }), VARIANT.STEAM);
    sandbox.cleanup();
  });

  it("never updates itself", () => {
    const identity = {
      variant: VARIANT.STEAM,
      updateFeedUrl: "https://example.com/releases.json"
    };
    assert.equal(selfUpdateSource({ identity }), undefined);
  });

  it("connects and disconnects Edge as the signed-in user", () => {
    const script = installScript({
      appId: "480",
      version: "1.2.3"
    });
    assert.match(script, /"Connect Edge 1\.2\.3"/u);
    assert.match(script, /"Command 1" "--install"\n\t+"AsCurrentUser" "1"/u);
    assert.match(script, /"Run Process On Uninstall"[\s\S]+"--uninstall"/u);
    assert.ok(script.includes(String.raw`"%INSTALLDIR%\\redist\\WindowsAppRuntimeInstall-x64.exe"`));
  });

  it("points the app build at its depot and the install script", () => {
    const app = appBuildScript({
      appId: "480",
      depotId: "481",
      description: "test"
    });
    assert.match(app, /"481" "depot_build_481.vdf"/u);
    assert.match(depotBuildScript({ depotId: "481" }), /"InstallScript" "installscript.vdf"/u);
  });
});
