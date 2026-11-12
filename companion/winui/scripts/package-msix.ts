/**
 * Builds the MSIX of Cyber Journeys on winui-svelte, in one of its two variants
 *
 *   node scripts/package-msix.ts               build, stage, pack unsigned (what the Store wants)
 *   node scripts/package-msix.ts --sign        ...and sign with a self-signed certificate
 *   node scripts/package-msix.ts --register    ...or register the staged files in place (Developer Mode)
 *   node scripts/package-msix.ts --skip-build  reuse the launcher and dist-app already built
 *   node scripts/package-msix.ts --stage-only  stage and stop (no pack, sign or register)
 *
 *   node scripts/package-msix.ts --variant=standalone [--base-url=<where the files are hosted>]
 *     the sideloadable build: its own identity and aliases, always signed with the CN=avi12 certificate this script
 *     mints in Cert:\CurrentUser\My, written to `.output/companion-winui/standalone` with the `.cer`, the install
 *     script and the `.appinstaller`; it is never registered, installed or trusted on this machine
 *
 * The stage is the install tree the hand-over copies to `%LOCALAPPDATA%\Cyber Journeys\app\<version>`:
 * the launcher, `runtime\node.exe`, `dist-app\`, `assets\` and `variant.json`; the Store build lands in
 * `.output/companion-winui`
 * Nothing is signed, registered or installed unless the flag says so
 */
import { buildManifest, packageVersion, readManifestValues } from "../package/manifest.ts";
import { VARIANT, VARIANTS } from "../src/core/variants.ts";
import type { Variant } from "../src/core/variants.ts";
import { build, run, stagePayload, OUTPUT_DIRECTORY as STORE_OUTPUT_DIRECTORY } from "./payload.ts";
import {
  APP_INSTALLER_NAME,
  buildAppInstaller,
  buildInstallScript,
  DEFAULT_BASE_URL,
  INSTALL_SCRIPT_NAME
} from "./standalone-files.ts";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync
} from "node:fs";
import { join } from "node:path";
import process from "node:process";

const SDK_BIN = String.raw`C:\Program Files (x86)\Windows Kits\10\bin`;
const DEPENDENCY_NAME = "Microsoft.WindowsAppRuntime.2";

const flags = new Set(process.argv.slice(2));

function optionOf(name: string) {
  return process.argv.slice(2).find(argument => argument.startsWith(`--${name}=`))?.slice(`--${name}=`.length);
}

const VARIANT_BUILT: Variant = optionOf("variant") === VARIANT.standalone ? VARIANT.standalone : VARIANT.store;
const IS_STANDALONE = VARIANT_BUILT === VARIANT.standalone;
const OUTPUT_DIRECTORY = IS_STANDALONE ? join(STORE_OUTPUT_DIRECTORY, "standalone") : STORE_OUTPUT_DIRECTORY;
const STAGE_DIRECTORY = join(STORE_OUTPUT_DIRECTORY, IS_STANDALONE ? "stage-standalone" : "stage");
const values = readManifestValues(VARIANT_BUILT);
const PACKAGE_VERSION = packageVersion(values.version);
const MSIX_NAME = `${values.name}_${PACKAGE_VERSION}_x64.msix`;
const MSIX_PATH = join(OUTPUT_DIRECTORY, MSIX_NAME);
const CERTIFICATE_NAME = `${values.name}.cer`;

function powershell(script: string) {
  return execFileSync("powershell", ["-NoProfile", "-NonInteractive", "-Command", script], { encoding: "utf8" }).trim();
}

function sdkTool(tool: string) {
  const [newest] = readdirSync(SDK_BIN)
    .filter(entry => /^\d+(\.\d+)+$/.test(entry))
    .toSorted((first, second) => second.localeCompare(first, "en", { numeric: true }))
    .map(sdk => join(SDK_BIN, sdk, "x64", `${tool}.exe`))
    .filter(path => existsSync(path));
  const isMissing = newest === undefined;
  if (isMissing) {
    throw new Error(`${tool}.exe is not in any Windows SDK under ${SDK_BIN}`);
  }

  return newest;
}

async function stage() {
  await stagePayload({
    directory: STAGE_DIRECTORY,
    variant: VARIANT_BUILT
  });
  const manifest = buildManifest(values);
  if (!manifest.includes(`<PackageDependency Name="${DEPENDENCY_NAME}"`)) {
    throw new Error(`AppxManifest.xml must declare the ${DEPENDENCY_NAME} PackageDependency: the runtime is not bundled`);
  }

  writeFileSync(join(STAGE_DIRECTORY, "AppxManifest.xml"), manifest, "utf8");
  console.log(`staged ${STAGE_DIRECTORY}`);
}

function pack() {
  run({
    file: sdkTool("makeappx"),
    args: ["pack", "/d", STAGE_DIRECTORY, "/p", MSIX_PATH, "/o"]
  });
  const hash = createHash("sha256").update(readFileSync(MSIX_PATH)).digest("hex");
  console.log(`packed ${MSIX_PATH} (${statSync(MSIX_PATH).size} bytes, sha256 ${hash})`);
}

/** On --sign and always for the standalone variant: a self-signed sideload certificate */
function sign() {
  const thumbprint = powershell(
    `
    $existing = Get-ChildItem Cert:\\CurrentUser\\My | Where-Object { $_.Subject -eq '${values.publisher}' } | Select-Object -First 1
    if (-not $existing) {
      $existing = New-SelfSignedCertificate -Type Custom -Subject '${values.publisher}' \`
        -KeyUsage DigitalSignature -FriendlyName '${values.name} sideload' \`
        -CertStoreLocation 'Cert:\\CurrentUser\\My' \`
        -TextExtension @('2.5.29.37={text}1.3.6.1.5.5.7.3.3', '2.5.29.19={text}Subject Type:End Entity')
    }
    $existing.Thumbprint
  `
  );
  run({
    file: sdkTool("signtool"),
    args: ["sign", "/fd", "SHA256", "/sha1", thumbprint, MSIX_PATH]
  });
  const certificatePath = join(OUTPUT_DIRECTORY, CERTIFICATE_NAME);
  powershell(`Export-Certificate -Cert 'Cert:\\CurrentUser\\My\\${thumbprint}' -FilePath '${certificatePath}' | Out-Null`);
  console.log(`signed with ${thumbprint}; the certificate is ${certificatePath}`);
}

/** The standalone variant's siblings of the `.msix`; nothing here touches this machine's trust or packages */
function writeStandaloneFiles() {
  const baseUrl = optionOf("base-url") ?? DEFAULT_BASE_URL;
  writeFileSync(
    join(OUTPUT_DIRECTORY, APP_INSTALLER_NAME),
    buildAppInstaller({
      baseUrl,
      name: values.name,
      publisher: values.publisher,
      version: PACKAGE_VERSION,
      msixName: MSIX_NAME
    }),
    "utf8"
  );
  writeFileSync(
    join(OUTPUT_DIRECTORY, INSTALL_SCRIPT_NAME),
    buildInstallScript({
      certificateName: CERTIFICATE_NAME,
      msixName: MSIX_NAME,
      alias: VARIANTS.standalone.trayAlias
    }),
    "utf8"
  );
  for (const file of [MSIX_NAME, CERTIFICATE_NAME, INSTALL_SCRIPT_NAME, APP_INSTALLER_NAME]) {
    console.log(`${file}: ${statSync(join(OUTPUT_DIRECTORY, file)).size} bytes`);
  }
}

/** Only on --register: Developer Mode's way of running the staged layout unsigned */
function register() {
  powershell(
    `
    Get-AppxPackage '${values.name}' | Remove-AppxPackage -ErrorAction SilentlyContinue
    Add-AppxPackage -Register '${join(STAGE_DIRECTORY, "AppxManifest.xml")}'
  `
  );
  console.log(`registered ${values.name} ${PACKAGE_VERSION} from ${STAGE_DIRECTORY}`);
}

mkdirSync(OUTPUT_DIRECTORY, { recursive: true });

const IS_REGISTER_WANTED = flags.has("--register");
const IS_REFUSED = IS_REGISTER_WANTED && IS_STANDALONE;
if (IS_REFUSED) {
  throw new Error("the standalone variant is never registered by the build: install the files on the target machine");
}

if (!flags.has("--skip-build")) {
  build();
}

await stage();

if (flags.has("--stage-only")) {
  process.exit(0);
}

if (IS_REGISTER_WANTED) {
  register();
} else {
  pack();

  const isSignWanted = flags.has("--sign") || IS_STANDALONE;
  if (isSignWanted) {
    sign();
  }

  if (IS_STANDALONE) {
    writeStandaloneFiles();
  }
}
