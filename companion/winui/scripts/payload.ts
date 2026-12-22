/**
 * The payload both variants ship: the launcher, the pinned `runtime
ode.exe`, `dist-app\` and `assets\`
 * (the MSIX adds its manifest, the standalone build its update feed address)
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";

import { extensionIdentitySchema, localAppData, packageSchema, storeIdentitySchema } from "#src/core/identity.ts";
import { IDENTITY_FILE_NAME, VARIANT_FILE_NAME } from "#src/core/variants.ts";
import type { Variant } from "#src/core/variants.ts";

const WINUI_DIRECTORY = fileURLToPath(new URL("../", import.meta.url));
const COMPANION_DIRECTORY = join(WINUI_DIRECTORY, "..");
export const OUTPUT_DIRECTORY = join(COMPANION_DIRECTORY, "..", ".output", "companion-winui");
const LAUNCHER_DIRECTORY = join(WINUI_DIRECTORY, "src-tauri", "launcher");
const LAUNCHER_BUILT = join(LAUNCHER_DIRECTORY, "target", "release", "cyber-journeys.exe");
const BUNDLE_DIRECTORY = join(WINUI_DIRECTORY, "dist-app");

/** Raise both together: the hash is node-v<version>-win-x64.zip's line in https://nodejs.org/dist/v<version>/SHASUMS256.txt */
const NODE_VERSION = "26.13.0";
const NODE_ZIP_SHA256 = "dcc60d59a0746999f99064a01c020445d54d84228c691cdbf25b49ac3b59150a";
export function localCacheDirectory(name: string) {
  return join(localAppData(), "cyber-journeys", name);
}

const NODE_CACHE = join(localCacheDirectory("node-cache"), `v${NODE_VERSION}`);

export function run({ file, args, cwd }: { file: string; args: string[]; cwd?: string }) {
  return execFileSync(file, args, {
    stdio: "inherit",
    ...(cwd === undefined ? {} : { cwd })
  });
}

/** Downloads `url` and answers with its bytes, refusing anything that does not hash to the pinned value */
export async function downloadPinned({ url, sha256 }: { url: string; sha256: string }) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`${url}: HTTP ${response.status}`);
  }

  const bytes = Buffer.from(await response.arrayBuffer());
  const actual = createHash("sha256").update(bytes).digest("hex");
  const isHashWrong = actual !== sha256;
  if (isHashWrong) {
    throw new Error(`${url} hashes to ${actual}, expected ${sha256}`);
  }

  return bytes;
}

async function pinnedNode() {
  const nodePath = join(NODE_CACHE, "node.exe");
  if (existsSync(nodePath)) {
    return nodePath;
  }

  mkdirSync(NODE_CACHE, { recursive: true });
  const zipName = `node-v${NODE_VERSION}-win-x64.zip`;
  const zip = await downloadPinned({
    url: `https://nodejs.org/dist/v${NODE_VERSION}/${zipName}`,
    sha256: NODE_ZIP_SHA256
  });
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

export function build() {
  run({
    file: "cargo",
    args: ["build", "--release"],
    cwd: LAUNCHER_DIRECTORY
  });
  run({
    file: "pnpm",
    args: ["exec", "winui", "build"],
    cwd: WINUI_DIRECTORY
  });
}

/** The tile and Store images come from the extension's logo renderer, the one source of the logo files */
function writeStoreImages(directory: string) {
  const assetsModule = pathToFileURL(join(COMPANION_DIRECTORY, "packaging", "assets.mjs")).href;
  run({
    file: process.execPath,
    args: [
      "-e",
      `import(${JSON.stringify(assetsModule)}).then(module => module.writeAssets(${JSON.stringify(directory)}))`
    ]
  });
}

function readCompanionJson(relativePath: string) {
  return JSON.parse(readFileSync(join(COMPANION_DIRECTORY, relativePath), "utf8"));
}

/** The version of the app, which is the one the release and the identity share */
export function companionVersion() {
  return packageSchema.parse(readCompanionJson("package.json")).version;
}

/** What the app reads from the repository when run from source, written down: a package has no repository around it */
function payloadIdentity(updateFeedUrl: string) {
  const app = packageSchema.parse(readCompanionJson("package.json"));
  return {
    updateFeedUrl,
    appName: app.name,
    version: app.version,
    displayName: storeIdentitySchema.parse(readCompanionJson("packaging/store-identity.json")).displayName,
    extensionId: extensionIdentitySchema.parse(readCompanionJson("../extension-identity.json")).extensionId
  };
}

/** Removes what is inside, not the folder: a running host has it as its working directory, which Windows keeps */
function emptyDirectory(directory: string) {
  mkdirSync(directory, { recursive: true });
  for (const entry of readdirSync(directory)) {
    rmSync(join(directory, entry), {
      recursive: true,
      force: true
    });
  }
}

/** Copies the payload into `directory`, which is emptied first, and names the variant beside the launcher */
export async function stagePayload({
  directory,
  variant,
  updateFeedUrl = ""
}: {
  directory: string;
  variant: Variant;
  updateFeedUrl?: string;
}) {
  const isBundleBuilt = existsSync(join(BUNDLE_DIRECTORY, "main.js"));
  const isLauncherBuilt = existsSync(LAUNCHER_BUILT);
  const isIncomplete = !isLauncherBuilt || !isBundleBuilt;
  if (isIncomplete) {
    throw new Error("the launcher or dist-app/main.js is missing: run without --skip-build");
  }

  const node = await pinnedNode();
  emptyDirectory(directory);
  mkdirSync(join(directory, "runtime"), { recursive: true });
  cpSync(LAUNCHER_BUILT, join(directory, "cyber-journeys.exe"));
  cpSync(node, join(directory, "runtime", "node.exe"));
  cpSync(BUNDLE_DIRECTORY, join(directory, "dist-app"), { recursive: true });
  cpSync(join(WINUI_DIRECTORY, "assets"), join(directory, "assets"), { recursive: true });
  writeStoreImages(join(directory, "assets"));
  writeFileSync(join(directory, IDENTITY_FILE_NAME), `${JSON.stringify(payloadIdentity(updateFeedUrl))}\n`, "utf8");
  writeFileSync(join(directory, VARIANT_FILE_NAME), `${JSON.stringify({ variant })}\n`, "utf8");
}
