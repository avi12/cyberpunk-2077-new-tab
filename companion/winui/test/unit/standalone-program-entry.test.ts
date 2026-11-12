import { VARIANT } from "../../src/core/variants.ts";
import { registerProgram, unregisterProgram } from "../../src/setup/program-entry.ts";
import { createMemoryRegistry, createSandbox, TEST_IDENTITY } from "./setup-fixtures.ts";
import assert from "node:assert/strict";
import { join } from "node:path";
import { afterEach, describe, test } from "node:test";

const FEED_URL = "https://updates.example/token/journeys/releases.json";
const sandboxes: Array<ReturnType<typeof createSandbox>> = [];

afterEach(() => {
  for (const sandbox of sandboxes.splice(0)) {
    sandbox.cleanup();
  }
});

function setUp(identity: typeof TEST_IDENTITY) {
  const sandbox = createSandbox();
  sandboxes.push(sandbox);
  const root = join(sandbox.localAppData, "Cyber Journeys");
  const calls: unknown[] = [];
  const options = {
    env: sandbox.env,
    registry: createMemoryRegistry().registry,
    identity,
    executablePath: join(root, "cyber-journeys.exe"),
    installProgram: (entry: unknown) => calls.push(entry),
    uninstallProgram: (entry: unknown) => calls.push(entry)
  };
  return {
    root,
    calls,
    options
  };
}

describe("the program entry of a standalone install", () => {
  test("PE-1 a build with a feed registers the root launcher and the install root, and unregisters the root", () => {
    const { root, calls, options } = setUp({
      ...TEST_IDENTITY,
      variant: VARIANT.standalone,
      updateFeedUrl: FEED_URL
    });
    assert.equal(registerProgram(options), true);
    assert.deepEqual(calls[0], {
      id: "cyber-journeys",
      displayName: "Cyber Journeys",
      publisher: "avi12",
      version: TEST_IDENTITY.version,
      root,
      launcher: join(root, "cyber-journeys.exe")
    });
    assert.equal(unregisterProgram(options), true);
    assert.deepEqual(calls[1], {
      id: "cyber-journeys",
      displayName: "Cyber Journeys",
      root
    });
  });

  test("PE-2 a build with no feed, and the Store build, write and remove nothing", () => {
    const { calls, options } = setUp(TEST_IDENTITY);
    assert.equal(registerProgram(options), false);
    assert.equal(unregisterProgram(options), false);
    assert.deepEqual(calls, []);
  });
});
