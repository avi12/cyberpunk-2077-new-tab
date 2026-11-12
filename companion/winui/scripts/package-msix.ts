/**
 * Builds the MSIX of Cyber Journeys on winui-svelte
 *
 *   node scripts/package-msix.ts               build, stage, pack unsigned (what the Store wants)
 *   node scripts/package-msix.ts --sign        ...and sign with a self-signed certificate
 *   node scripts/package-msix.ts --register    ...or register the staged files in place (Developer Mode)
 *   node scripts/package-msix.ts --skip-build  reuse the launcher and dist-app already built
 *
 * The stage is the install tree the hand-over copies to `%LOCALAPPDATA%\Cyber Journeys\app\<version>`:
 * the launcher, `runtime\node.exe`, `dist-app\`, `assets\`; everything lands in `.output/companion-winui`
 * Nothing is signed, registered or installed unless the flag says so
 */
import { buildManifest, packageVersion, readManifestValues } from "../package/manifest.ts";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync
} from "node:fs";
import { join } from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";

const WINUI_DIRECTORY = fileURLToPath(new URL("../", import.meta.url));
const COMPANION_DIRECTORY = join(WINUI_DIRECTORY, "..");
const OUTPUT_DIRECTORY = join(COMPANION_DIRECTORY, "..", ".output", "companion-winui");
const STAGE_DIRECTORY = join(OUTPUT_DIRECTORY, "stage");
const LAUNCHER_DIRECTORY = join(WINUI_DIRECTORY, "src-tauri", "launcher");
const LAUNCHER_BUILT = join(LAUNCHER_DIRECTORY, "target", "release", "cyber-journeys.exe");
const BUNDLE_DIRECTORY = join(WINUI_DIRECTORY, "dist-app");
const SDK_BIN = String.raw`C:\Program Files (x86)\Windows Kits\10\bin`;
const DEPENDENCY_NAME = "Microsoft.WindowsAppRuntime.2";

/** Raise both together: the hash is node-v<version>-win-x64.zip's line in https://nodejs.org/dist/v<version>/SHASUMS256.txt */
const NODE_VERSION = "26.13.0";
const NODE_ZIP_SHA256 = "dcc60d59a0746999f99064a01c020445d54d84228c691cdbf25b49ac3b59150a";
const NODE_CACHE = join(process.env["LOCALAPPDATA"] ?? "", "cyber-journeys", "node-cache", `v${NODE_VERSION}`);

const flags = new Set(process.argv.slice(2));
const values = readManifestValues();
const PACKAGE_VERSION = packageVersion(values.version);
const MSIX_PATH = join(OUTPUT_DIRECTORY, `${values.name}_${PACKAGE_VERSION}_x64.msix`);

function run({ file, args, cwd }: {
  file: string;
  args: string[];
  cwd?: string;
}) {
  return execFileSync(file, args, {
    stdio: "inherit",
    ...(cwd === undefined ? {} : { cwd })
  });
}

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

async function pinnedNode() {
  const nodePath = join(NODE_CACHE, "node.exe");
  if (existsSync(nodePath)) {
    return nodePath;
  }

  mkdirSync(NODE_CACHE, { recursive: true });
  const zipName = `node-v${NODE_VERSION}-win-x64.zip`;
  const response = await fetch(`https://nodejs.org/dist/v${NODE_VERSION}/${zipName}`);
  if (!response.ok) {
    throw new Error(`${zipName}: HTTP ${response.status}`);
  }

  const zip = Buffer.from(await response.arrayBuffer());
  const actual = createHash("sha256").update(zip).digest("hex");
  const isHashWrong = actual !== NODE_ZIP_SHA256;
  if (isHashWrong) {
    throw new Error(`${zipName} hashes to ${actual}, expected ${NODE_ZIP_SHA256}`);
  }

  const zipPath = join(NODE_CACHE, zipName);
  const extractDirectory = join(NODE_CACHE, "extract");
  writeFileSync(zipPath, zip);
  mkdirSync(extractDirectory, { recursive: true });
  run({
    file: join(process.env["SystemRoot"] ?? String.raw`C:\Windows`, "System32", "tar.exe"),
    args: ["-xf", zipPath, "-C", extractDirectory]
  });
  cpSync(join(extractDirectory, `node-v${NODE_VERSION}-win-x64`, "node.exe"), nodePath);
  rmSync(zipPath, { force: true });
  rmSync(extractDirectory, {
    recursive: true,
    force: true
  });
  return nodePath;
}

function build() {
  run({
    file: "cargo",
    args: ["build", "--release"],
    cwd: LAUNCHER_DIRECTORY
  });
  run({
    file: process.execPath,
    args: ["scripts/build-app.ts"],
    cwd: WINUI_DIRECTORY
  });
}

/** The tile and Store images come from the C# build's own renderer, the one source of the logo files */
function writeStoreImages(directory: string) {
  const assetsModule = pathToFileURL(join(COMPANION_DIRECTORY, "packaging", "assets.mjs")).href;
  run({
    file: process.execPath,
    args: ["-e", `import(${JSON.stringify(assetsModule)}).then(module => module.writeAssets(${JSON.stringify(directory)}))`]
  });
}

async function stage() {
  const isBundleBuilt = existsSync(join(BUNDLE_DIRECTORY, "main.js"));
  const isLauncherBuilt = existsSync(LAUNCHER_BUILT);
  const isIncomplete = !isLauncherBuilt || !isBundleBuilt;
  if (isIncomplete) {
    throw new Error("the launcher or dist-app\\main.js is missing: run without --skip-build");
  }

  const node = await pinnedNode();
  rmSync(STAGE_DIRECTORY, {
    recursive: true,
    force: true
  });
  mkdirSync(join(STAGE_DIRECTORY, "runtime"), { recursive: true });
  cpSync(LAUNCHER_BUILT, join(STAGE_DIRECTORY, "cyber-journeys.exe"));
  cpSync(node, join(STAGE_DIRECTORY, "runtime", "node.exe"));
  cpSync(BUNDLE_DIRECTORY, join(STAGE_DIRECTORY, "dist-app"), { recursive: true });
  cpSync(join(WINUI_DIRECTORY, "assets"), join(STAGE_DIRECTORY, "assets"), { recursive: true });
  writeStoreImages(join(STAGE_DIRECTORY, "assets"));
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

/** Only on --sign: a self-signed certificate for a sideload; Partner Center re-signs the upload */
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
  const certificatePath = join(OUTPUT_DIRECTORY, `${values.name}.cer`);
  powershell(`Export-Certificate -Cert 'Cert:\\CurrentUser\\My\\${thumbprint}' -FilePath '${certificatePath}' | Out-Null`);
  console.log(`signed with ${thumbprint}; trust it once from an elevated prompt:`);
  console.log(`  certutil -addstore -f TrustedPeople "${certificatePath}"`);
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

if (!flags.has("--skip-build")) {
  build();
}

await stage();

if (flags.has("--register")) {
  register();
} else {
  pack();

  if (flags.has("--sign")) {
    sign();
  }
}
