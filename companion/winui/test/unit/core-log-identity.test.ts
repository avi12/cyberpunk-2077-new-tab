import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

import { aliasPath, appDataDirectory, IDENTITY, loadIdentity } from "#src/core/identity.ts";
import { logFilePath, writeLog } from "#src/core/log.ts";

import { createSandbox } from "./core-fixtures.ts";

const companionRoot = new URL("../../../", import.meta.url);

function readJson(relative: string) {
  return JSON.parse(readFileSync(new URL(relative, companionRoot), "utf8"));
}

describe("log format and rotation", () => {
  test("a line is local time, two spaces, the message, a newline", () => {
    const sandbox = createSandbox();
    const now = new Date(2026, 0, 5, 7, 8, 9);
    writeLog({
      message: "hello",
      directory: sandbox.appData,
      now: () => now
    });
    writeLog({
      message: "again",
      directory: sandbox.appData,
      now: () => now
    });

    assert.equal(
      readFileSync(logFilePath(sandbox.appData), "utf8"),
      "2026-01-05 07:08:09  hello\n2026-01-05 07:08:09  again\n"
    );
    sandbox.dispose();
  });

  test("the directory is created when missing", () => {
    const sandbox = createSandbox();
    const nested = path.join(sandbox.root, "a", "b");
    writeLog({
      message: "x",
      directory: nested
    });

    assert.equal(existsSync(logFilePath(nested)), true);
    sandbox.dispose();
  });

  test("a log at 256 KiB rotates to .log.1, replacing the old one", () => {
    const sandbox = createSandbox();
    const file = logFilePath(sandbox.appData);
    writeFileSync(`${file}.1`, "ancient");
    writeFileSync(file, "x".repeat(256 * 1024));
    writeLog({
      message: "fresh",
      directory: sandbox.appData
    });

    assert.equal(statSync(`${file}.1`).size, 256 * 1024);
    assert.match(readFileSync(file, "utf8"), /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d {2}fresh\n$/);
    sandbox.dispose();
  });

  test("a log just under 256 KiB does not rotate", () => {
    const sandbox = createSandbox();
    const file = logFilePath(sandbox.appData);
    writeFileSync(file, "x".repeat(256 * 1024 - 1));
    writeLog({
      message: "more",
      directory: sandbox.appData
    });

    assert.equal(existsSync(`${file}.1`), false);
    sandbox.dispose();
  });

  test("never throws, even when the directory is a file", () => {
    const sandbox = createSandbox();
    const blocker = path.join(sandbox.root, "blocker");
    writeFileSync(blocker, "");

    assert.doesNotThrow(() =>
      writeLog({
        message: "x",
        directory: blocker
      })
    );
    sandbox.dispose();
  });
});

describe("identity", () => {
  test("the constants are the C# ones", () => {
    assert.equal(IDENTITY.hostName, "com.avi12.cyber_journeys");
    assert.equal(IDENTITY.hostAlias, "cyber-journeys-host.exe");
    assert.equal(IDENTITY.appDataFolder, "Cyber Journeys");
    assert.equal(IDENTITY.hostFolder, "host");
    assert.equal(IDENTITY.authorUrl, "https://avi12.com");
  });

  test("appName and version come from companion/package.json, the rest from the identity files", () => {
    assert.equal(IDENTITY.appName, readJson("package.json").name);
    assert.equal(IDENTITY.version, readJson("package.json").version);
    assert.equal(IDENTITY.displayName, readJson("packaging/store-identity.json").displayName);
    assert.equal(IDENTITY.extensionId, readJson("../extension-identity.json").extensionId);
    assert.equal(IDENTITY.isStoreBuild, false);
  });

  test("an override replaces members without reading their files", () => {
    const identity = loadIdentity({
      root: new URL("file:///nowhere/"),
      override: {
        appName: "a",
        version: "9.9.9",
        displayName: "D",
        extensionId: "e",
        isStoreBuild: true
      }
    });

    assert.equal(identity.version, "9.9.9");
    assert.equal(identity.displayName, "D");
    assert.equal(identity.isStoreBuild, true);
  });

  test("paths follow LOCALAPPDATA", () => {
    const env = { LOCALAPPDATA: "C:\\Users\\x\\AppData\\Local" };

    assert.equal(appDataDirectory(env), "C:\\Users\\x\\AppData\\Local\\Cyber Journeys");
    assert.equal(
      aliasPath({
        alias: "a.exe",
        env
      }),
      "C:\\Users\\x\\AppData\\Local\\Microsoft\\WindowsApps\\a.exe"
    );
  });
});
