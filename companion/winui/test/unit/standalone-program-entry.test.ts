import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, test } from "node:test";

import { registerProgram, unregisterProgram } from "#src/setup/program-entry.ts";

import { createSandbox, STANDALONE_IDENTITY, TEST_IDENTITY } from "./setup-fixtures.ts";

function setUp(identity: typeof TEST_IDENTITY) {
  const { installRoot, setupOptions } = createSandbox();
  const calls: unknown[] = [];
  const options = {
    ...setupOptions,
    identity,
    executablePath: join(installRoot, "cyber-journeys.exe"),
    installProgram: (entry: unknown) => calls.push(entry),
    uninstallProgram: (entry: unknown) => calls.push(entry)
  };
  return {
    root: installRoot,
    calls,
    options
  };
}

describe("the program entry of a standalone install", () => {
  test("PE-1 a build with a feed registers the root launcher and the install root, and unregisters the root", () => {
    const { root, calls, options } = setUp(STANDALONE_IDENTITY);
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
