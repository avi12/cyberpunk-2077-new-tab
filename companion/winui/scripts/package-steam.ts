import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import process from "node:process";
import { parseArgs } from "node:util";

import { z } from "zod";

/**
 * Stages the Steam depot in `.output/companion-winui/steam`: the payload plus the Windows App Runtime installer in
 * `content`, the install script and the SteamPipe build scripts; nothing is uploaded
 *
 *   node scripts/package-steam.ts --app-id=<id> --depot-id=<id> [--skip-build]
 *   node scripts/package-steam.ts --stage-only [--skip-build]
 *
 * Upload with `steamcmd +login <account> +run_app_build <full path of app_build_<id>.vdf> +quit`
 * `--stage-only` writes just the payload and the installer, for a machine with no Steamworks ids
 */
import { VARIANT } from "#src/core/variants.ts";

import {
  build,
  companionVersion,
  downloadPinned,
  localCacheDirectory,
  OUTPUT_DIRECTORY,
  stagePayload
} from "./payload.ts";
import {
  appBuildScript,
  CONTENT_FOLDER,
  depotBuildFileName,
  depotBuildScript,
  INSTALL_SCRIPT_FILE_NAME,
  installScript,
  RUNTIME_INSTALLER_PATH
} from "./steam-files.ts";

/** Satisfies the package manifest's `Microsoft.WindowsAppRuntime.2` 2.2; raise the version, address and hash together */
const RUNTIME_VERSION = "2.2.0";
const RUNTIME_URL = `https://aka.ms/windowsappsdk/2.2/${RUNTIME_VERSION}/windowsappruntimeinstall-x64.exe`;
const RUNTIME_SHA256 = "e14abfeedd61ccf1e1b9618a9d4e8e5cad6b6a0becbacf159a50718d047eb927";
const RELEASE_DIRECTORY = join(OUTPUT_DIRECTORY, "steam");
const CONTENT_DIRECTORY = join(RELEASE_DIRECTORY, CONTENT_FOLDER);

const steamIdSchema = z.string().regex(/^[1-9]\d*$/u);
const idsSchema = z.object({
  "app-id": steamIdSchema,
  "depot-id": steamIdSchema
});

async function runtimeInstaller() {
  const cached = join(localCacheDirectory("windows-app-runtime-cache"), RUNTIME_VERSION, "installer.exe");
  if (existsSync(cached)) {
    return readFileSync(cached);
  }

  const installer = await downloadPinned({
    url: RUNTIME_URL,
    sha256: RUNTIME_SHA256
  });
  mkdirSync(dirname(cached), { recursive: true });
  writeFileSync(cached, installer);
  return installer;
}

const { values } = parseArgs({
  options: {
    "app-id": {
      type: "string"
    },
    "depot-id": {
      type: "string"
    },
    "stage-only": {
      type: "boolean"
    },
    "skip-build": {
      type: "boolean"
    }
  }
});
const IS_STAGE_ONLY = values["stage-only"] === true;
const parsedIds = idsSchema.safeParse(values);
const IS_REFUSED = !IS_STAGE_ONLY && !parsedIds.success;
if (IS_REFUSED) {
  throw new Error("pass --app-id=<id> and --depot-id=<id> from Steamworks, or --stage-only");
}

if (values["skip-build"] !== true) {
  build();
}

await stagePayload({
  directory: CONTENT_DIRECTORY,
  variant: VARIANT.STEAM
});
const installerPath = join(CONTENT_DIRECTORY, RUNTIME_INSTALLER_PATH);
mkdirSync(dirname(installerPath), { recursive: true });
writeFileSync(installerPath, await runtimeInstaller());

if (IS_STAGE_ONLY || !parsedIds.success) {
  console.log(`staged ${CONTENT_DIRECTORY}`);
  process.exit(0);
}

const appId = parsedIds.data["app-id"];
const depotId = parsedIds.data["depot-id"];
const appBuildPath = join(RELEASE_DIRECTORY, `app_build_${appId}.vdf`);
writeFileSync(
  join(CONTENT_DIRECTORY, INSTALL_SCRIPT_FILE_NAME),
  installScript({
    appId,
    version: companionVersion()
  }),
  "utf8"
);
writeFileSync(join(RELEASE_DIRECTORY, depotBuildFileName(depotId)), depotBuildScript({ depotId }), "utf8");
writeFileSync(
  appBuildPath,
  appBuildScript({
    appId,
    depotId,
    description: `Cyber Journeys ${companionVersion()}`
  }),
  "utf8"
);
console.log(`staged ${appBuildPath}`);
