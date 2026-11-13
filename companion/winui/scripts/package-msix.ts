import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";

/**
 * Builds the Store MSIX of Cyber Journeys on winui-svelte (the standalone build is `release-standalone.ts`)
 *
 *   node scripts/package-msix.ts               build, stage, pack unsigned (what the Store wants)
 *   node scripts/package-msix.ts --sign        ...and sign with a self-signed certificate
 *   node scripts/package-msix.ts --register    ...or register the staged files in place (Developer Mode)
 *   node scripts/package-msix.ts --skip-build  reuse the launcher and dist-app already built
 *   node scripts/package-msix.ts --stage-only  stage and stop (no pack, sign or register)
 *
 * The stage is the install tree the hand-over copies to `%LOCALAPPDATA%\Cyber Journeys\app\<version>`:
 * the launcher, `runtime\node.exe`, `dist-app\`, `assets\` and `variant.json`; the Store build lands in
 * `.output/companion-winui`
 * Nothing is signed, registered or installed unless the flag says so
 */
import { buildManifest, packageVersion, readManifestValues } from "../package/manifest.ts";
import { VARIANT } from "../src/core/variants.ts";
import { build, OUTPUT_DIRECTORY, run, stagePayload } from "./payload.ts";

const SDK_BIN = String.raw`C:\Program Files (x86)\Windows Kits\10\bin`;
const DEPENDENCY_NAME = "Microsoft.WindowsAppRuntime.2";

const flags = new Set(process.argv.slice(2));

const STAGE_DIRECTORY = join(OUTPUT_DIRECTORY, "stage");
const values = readManifestValues();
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
    variant: VARIANT.store
  });
  const manifest = buildManifest(values);
  if (!manifest.includes(`<PackageDependency Name="${DEPENDENCY_NAME}"`)) {
    throw new Error(
      `AppxManifest.xml must declare the ${DEPENDENCY_NAME} PackageDependency: the runtime is not bundled`
    );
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

/** On --sign: a self-signed certificate, for trying the package on this machine */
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
  powershell(
    `Export-Certificate -Cert 'Cert:\\CurrentUser\\My\\${thumbprint}' -FilePath '${certificatePath}' | Out-Null`
  );
  console.log(`signed with ${thumbprint}; the certificate is ${certificatePath}`);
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

  if (flags.has("--sign")) {
    sign();
  }
}
