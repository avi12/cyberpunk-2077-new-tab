import assert from "node:assert/strict";
import { test } from "node:test";

import { isStartManagedByWindows, isStartWithWindowsEnabled, setStartWithWindows } from "#src/setup/startup.ts";

import { createMemoryRegistry, createSandbox, TEST_IDENTITY } from "./setup-fixtures.ts";

const RUN_KEY = String.raw`Software\Microsoft\Windows\CurrentVersion\Run`;

function setup(executablePath: string) {
  const sandbox = createSandbox();
  const memory = createMemoryRegistry();
  const options = {
    env: sandbox.env,
    registry: memory.registry,
    identity: TEST_IDENTITY,
    executablePath
  };
  return {
    memory,
    options
  };
}

const PLAIN = String.raw`D:\apps\cyber-journeys.exe`;
const PACKAGED = String.raw`C:\Program Files\WindowsApps\x\cyber-journeys.exe`;

test("ST-1 packaged means Windows owns the switch and set writes nothing", () => {
  const { memory, options } = setup(PACKAGED);
  assert.equal(isStartManagedByWindows(options), true);
  assert.equal(
    setStartWithWindows({
      isEnabled: true,
      options
    }),
    false
  );
  assert.deepEqual(memory.calls, []);
});

test("ST-2 unpackaged writes the Run value named after the display name with the tray command", () => {
  const { memory, options } = setup(PLAIN);
  assert.equal(isStartManagedByWindows(options), false);
  setStartWithWindows({
    isEnabled: true,
    options
  });
  assert.equal(memory.registry.readValue(RUN_KEY, "Cyber Journeys"), String.raw`"D:\apps\cyber-journeys.exe" tray`);
});

test("ST-3 enabled is the value existing, and turning off deletes it", () => {
  const { options } = setup(PLAIN);
  assert.equal(isStartWithWindowsEnabled(options), false);
  setStartWithWindows({
    isEnabled: true,
    options
  });
  assert.equal(isStartWithWindowsEnabled(options), true);
  setStartWithWindows({
    isEnabled: false,
    options
  });
  assert.equal(isStartWithWindowsEnabled(options), false);
});

test("ST-4 set returns the read-back state and rewrites a stale command", () => {
  const { memory, options } = setup(PLAIN);
  memory.registry.setValue(RUN_KEY, "Cyber Journeys", "old");
  assert.equal(
    setStartWithWindows({
      isEnabled: true,
      options
    }),
    true
  );
  assert.equal(memory.registry.readValue(RUN_KEY, "Cyber Journeys"), String.raw`"D:\apps\cyber-journeys.exe" tray`);
  assert.equal(
    setStartWithWindows({
      isEnabled: false,
      options
    }),
    false
  );
});
