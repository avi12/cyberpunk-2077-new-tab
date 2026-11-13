import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { pathToFileURL } from "node:url";

import { IDENTITY } from "../../src/core/identity.ts";
import { frame } from "../../src/core/native-message.ts";
import { LAUNCHER_FILE_NAME, VARIANT, VARIANT_FILE_NAME } from "../../src/core/variants.ts";
import { EDGE_KEY, isSandboxKeyGone, queryRegistry } from "./sandbox.ts";

const PROJECT_ROOT = path.join(import.meta.dirname, "..", "..");
const STAGE = path.join(PROJECT_ROOT, "..", "..", ".output", "companion-winui", "stage-standalone");
const NODE_FLAGS = ["--disable-warning=ExperimentalWarning"];
const PRELOAD = path.join(import.meta.dirname, "standalone-registry-preload.ts");
const KEY_PREFIX = `Software\\CyberJourneysStandaloneTest-${randomBytes(6).toString("hex")}\\`;
const COMMAND_TIMEOUT_MILLISECONDS = 60_000;
const STAGE_TIMEOUT_MILLISECONDS = 300_000;
const FRAME_HEADER_BYTES = 4;

let root = "";
let installRoot = "";
let versionFolder = "";
let launcher = "";
let environment: NodeJS.ProcessEnv = {};

function deleteSubtree() {
  try {
    execFileSync("reg.exe", ["delete", `HKCU\\${KEY_PREFIX.replace(/\\$/u, "")}`, "/f"], {
      stdio: ["ignore", "pipe", "pipe"]
    });
  } catch {
    // never created
  }
}

function launch(args: string[]) {
  return spawnSync(
    path.join(versionFolder, "runtime", "node.exe"),
    [...NODE_FLAGS, path.join(versionFolder, "dist-app", "main.js"), ...args],
    {
      env: {
        ...environment,

        WINUI_SVELTE_APP_DIR: versionFolder,
        WINUI_SVELTE_INSTALL_ROOT: installRoot,
        CYBER_JOURNEYS_LAUNCHER: path.join(versionFolder, LAUNCHER_FILE_NAME)
      },
      encoding: "utf8",
      timeout: COMMAND_TIMEOUT_MILLISECONDS,
      windowsHide: true
    }
  );
}

function askHost(request: string) {
  return new Promise<{
    stdout: Buffer;
    code: number | null;
  }>((resolve, reject) => {
    const child = spawn(launcher, [`chrome-extension://${IDENTITY.extensionId}/`], {
      env: environment,
      windowsHide: true
    });
    const chunks: Buffer[] = [];
    child.stdout.on("data", chunk => chunks.push(chunk));
    child.once("error", reject);
    child.once("close", code =>
      resolve({
        stdout: Buffer.concat(chunks),
        code
      })
    );
    child.stdin.end(frame(request));
  });
}

describe("the standalone variant installed per user, through the root launcher, in a sandbox", () => {
  before(() => {
    execFileSync(process.execPath, [...NODE_FLAGS, "scripts/release-standalone.ts", "--skip-build", "--stage-only"], {
      cwd: PROJECT_ROOT,
      stdio: ["ignore", "pipe", "pipe"],
      timeout: STAGE_TIMEOUT_MILLISECONDS
    });
    root = mkdtempSync(path.join(tmpdir(), "cyber-standalone-it-"));
    installRoot = path.join(root, "local", IDENTITY.appDataFolder);
    versionFolder = path.join(installRoot, `app-${IDENTITY.version}`);
    launcher = path.join(installRoot, LAUNCHER_FILE_NAME);
    cpSync(STAGE, versionFolder, { recursive: true });
    cpSync(path.join(STAGE, LAUNCHER_FILE_NAME), launcher);
    environment = {
      ...process.env,
      LOCALAPPDATA: path.join(root, "local"),
      NODE_OPTIONS: `--import ${pathToFileURL(PRELOAD).href}`,
      CYBER_JOURNEYS_TEST_REGISTRY_PREFIX: KEY_PREFIX
    };
  });

  after(() => {
    deleteSubtree();
    rmSync(root, {
      recursive: true,
      force: true
    });
  });

  test("the payload names its variant and holds the launcher, the runtime and the bundle", () => {
    assert.deepEqual(JSON.parse(readFileSync(path.join(STAGE, VARIANT_FILE_NAME), "utf8")), {
      variant: VARIANT.standalone
    });
    assert.ok(existsSync(path.join(STAGE, "runtime", "node.exe")));
    assert.ok(existsSync(path.join(STAGE, "dist-app", "main.js")));
    assert.equal(existsSync(path.join(STAGE, "AppxManifest.xml")), false, "a standalone payload is not a package");
  });

  test("install, the host and uninstall work from the staged folder", async () => {
    const installed = launch(["install"]);
    assert.equal(installed.status, 0, installed.stderr);

    const manifestPath = path.join(
      root,
      "local",
      IDENTITY.appDataFolder,
      IDENTITY.hostFolder,
      `${IDENTITY.hostName}.json`
    );
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    assert.equal(
      manifest.path,
      launcher,
      "Edge would spawn the root launcher, which never moves, not the one in a version folder"
    );
    assert.match(
      queryRegistry({
        keyPrefix: KEY_PREFIX,
        key: EDGE_KEY
      }) ?? "",
      /\.json/u
    );

    assert.equal(launch(["status"]).status, 0);

    const answer = await askHost(JSON.stringify({ kind: "version" }));
    assert.equal(answer.code, 0);
    const length = answer.stdout.readUInt32LE(0);
    assert.equal(answer.stdout.length, FRAME_HEADER_BYTES + length, "stdout holds one frame and nothing else");
    const body = JSON.parse(answer.stdout.subarray(FRAME_HEADER_BYTES).toString("utf8"));
    assert.equal(answer.stdout.length > 0, true, "the root launcher forwarded to the newest version folder");
    assert.equal(body.ok, true);
    assert.equal(body.version, IDENTITY.version);

    assert.equal(launch(["uninstall"]).status, 0);
    assert.equal(existsSync(manifestPath), false);
    assert.equal(
      queryRegistry({
        keyPrefix: KEY_PREFIX,
        key: EDGE_KEY
      }),
      undefined
    );
  });

  test("the sandbox subtree is gone afterwards", () => {
    deleteSubtree();
    assert.equal(isSandboxKeyGone(KEY_PREFIX), true);
  });
});
