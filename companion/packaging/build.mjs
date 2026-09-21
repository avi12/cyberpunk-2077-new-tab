/**
 * Builds the companion's MSIX.
 *
 *   pnpm journeys:package             stage the payload and pack it
 *   pnpm journeys:package --sign      ...and sign it with a self-signed certificate
 *   pnpm journeys:package --register  ...or skip packing and register the staged files in place
 *
 * `--register` is the one to test with. It needs Developer Mode rather than a signature, and it
 * installs the very layout that goes into the package, so the manifest, the capabilities and the
 * app execution alias all behave exactly as they will once packed.
 *
 * The payload is a directory. `dotnet/` is a WinUI app published self-contained, so the runtime and
 * the Windows App SDK travel with it - which is what lets a reader start it the moment the Store has
 * handed it over, with nothing to install first. The assets and the manifest join it in the stage.
 */

import { writeAssets } from "./assets.mjs";
import {
  buildManifest,
  EXECUTABLE,
  PACKAGE_NAME,
  PACKAGE_VERSION,
  PUBLISHER
} from "./manifest.mjs";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync
} from "node:fs";
import { dirname, join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const PACKAGING_DIR = dirname(fileURLToPath(import.meta.url));
const COMPANION_DIR = join(PACKAGING_DIR, "..");
const REPO_DIR = join(COMPANION_DIR, "..");
const OUT_DIR = join(REPO_DIR, ".output", "companion");
const STAGE_DIR = join(OUT_DIR, "stage");
const MSIX_PATH = join(OUT_DIR, `${PACKAGE_NAME}_${PACKAGE_VERSION}_x64.msix`);

const PROJECT_DIR = join(COMPANION_DIR, "dotnet");

const SDK_BIN = "C:\\Program Files (x86)\\Windows Kits\\10\\bin";

/** The newest installed SDK that has the tool, so a machine with several is not a coin toss. */
function sdkTool(tool) {
  const candidates = readdirSync(SDK_BIN)
    .filter(entry => /^\d+(\.\d+)+$/.test(entry))
    .sort((first, second) => second.localeCompare(first, "en", { numeric: true }))
    .map(version => join(SDK_BIN, version, "x64", `${tool}.exe`))
    .filter(path => existsSync(path));
  if (candidates.length === 0) {
    throw new Error(`${tool}.exe is not in any Windows SDK under ${SDK_BIN} - install the Windows 10/11 SDK`);
  }

  return candidates[0];
}

function powershell(script) {
  return execFileSync("powershell", ["-NoProfile", "-NonInteractive", "-Command", script], {
    encoding: "utf8"
  }).trim();
}

/**
 * Published straight into the staging directory rather than found afterwards: where the output lands
 * by default depends on the framework and the runtime identifier, which are the csproj's business
 * and not this script's.
 */
function build() {
  rmSync(STAGE_DIR, {
    recursive: true,
    force: true
  });
  mkdirSync(STAGE_DIR, { recursive: true });

  execFileSync("dotnet", ["publish", PROJECT_DIR, "-c", "Release", "-o", STAGE_DIR, "--nologo"], {
    stdio: "inherit"
  });

  const executablePath = join(STAGE_DIR, EXECUTABLE);
  if (!existsSync(executablePath)) {
    throw new Error(`the build produced no ${EXECUTABLE} - looked in ${STAGE_DIR}`);
  }

  return executablePath;
}

function stage(executablePath) {
  writeFileSync(join(STAGE_DIR, "AppxManifest.xml"), buildManifest(), "utf8");
  const assets = writeAssets(join(STAGE_DIR, "assets"));

  // The whole directory, because the executable's own size stopped meaning anything the day the
  // runtime started travelling beside it - what goes to the Store is everything under the stage.
  const { files, bytes } = measure(STAGE_DIR);
  console.log(`staged ${STAGE_DIR}`);
  console.log(`  payload   : ${EXECUTABLE} and ${files - 1} files beside it (${bytes} bytes)`);
  console.log(`  assets    : ${assets.length} images`);
}

/** How much there is, walked once - `makeappx` is about to read every one of them anyway. */
function measure(directory) {
  let files = 0;
  let bytes = 0;
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      const nested = measure(path);
      files += nested.files;
      bytes += nested.bytes;
      continue;
    }

    files += 1;
    bytes += statSync(path).size;
  }

  return { files, bytes };
}

function pack() {
  execFileSync(sdkTool("makeappx"), ["pack", "/d", STAGE_DIR, "/p", MSIX_PATH, "/o"], {
    stdio: "inherit"
  });
  console.log(`packed ${MSIX_PATH}`);
}

/**
 * A signature Windows will accept for a sideload, reused across builds so the machine only has to be
 * told to trust one certificate. It is not what the Store signs with - Partner Center re-signs the
 * upload with the publisher identity in `store-identity.json`.
 */
function sign() {
  const thumbprint = powershell(
    `
    $existing = Get-ChildItem Cert:\\CurrentUser\\My |
      Where-Object { $_.Subject -eq '${PUBLISHER}' } | Select-Object -First 1
    if (-not $existing) {
      $existing = New-SelfSignedCertificate -Type Custom -Subject '${PUBLISHER}' \`
        -KeyUsage DigitalSignature -FriendlyName '${PACKAGE_NAME} sideload' \`
        -CertStoreLocation 'Cert:\\CurrentUser\\My' \`
        -TextExtension @('2.5.29.37={text}1.3.6.1.5.5.7.3.3', '2.5.29.19={text}Subject Type:End Entity')
    }
    $existing.Thumbprint
  `
  );

  execFileSync(sdkTool("signtool"), ["sign", "/fd", "SHA256", "/sha1", thumbprint, MSIX_PATH], {
    stdio: "inherit"
  });

  // Windows installs a sideloaded package only once its certificate is trusted machine-wide, which
  // is the one step here that needs elevation - so it is handed over as a command, not a hint.
  const certificatePath = join(OUT_DIR, `${PACKAGE_NAME}.cer`);
  powershell(
    `Export-Certificate -Cert 'Cert:\\CurrentUser\\My\\${thumbprint}' -FilePath '${certificatePath}' | Out-Null`
  );

  console.log(`signed with ${thumbprint}`);
  console.log("to install it here, trust the certificate once from an elevated prompt:");
  console.log(`  certutil -addstore -f TrustedPeople "${certificatePath}"`);
  console.log(`then: Add-AppxPackage "${MSIX_PATH}"`);
}

/**
 * Installs the staged layout as-is - Developer Mode's way of running a package before signing it.
 * The old registration goes first: a development package cannot be re-registered over itself at the
 * same version, and a rebuild almost never bumps the version.
 */
function register() {
  powershell(
    `
    Get-AppxPackage '${PACKAGE_NAME}' | Remove-AppxPackage -ErrorAction SilentlyContinue
    Add-AppxPackage -Register '${join(STAGE_DIR, "AppxManifest.xml")}'
  `
  );
  console.log(`registered ${PACKAGE_NAME} ${PACKAGE_VERSION} from ${STAGE_DIR}`);
  console.log("launch it from the Start menu, or run \"Cyberpunk Journeys\" from the app list");
}

mkdirSync(OUT_DIR, { recursive: true });
stage(build());

const flags = new Set(process.argv.slice(2));
if (flags.has("--register")) {
  register();
} else {
  pack();

  if (flags.has("--sign")) {
    sign();
  }
}
