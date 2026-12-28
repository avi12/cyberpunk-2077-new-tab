import assert from "node:assert/strict";
import { test } from "node:test";

import { isStartManagedByWindows, isStartWithWindowsEnabled, setStartWithWindows } from "#src/setup/startup.ts";

import { createSandbox, RUN_KEY } from "./setup-fixtures.ts";

const PLAIN = String.raw`D:\apps\cyber-journeys.exe`;
const PACKAGED = String.raw`C:\Program Files\WindowsApps\x\cyber-journeys.exe`;

function setup(executablePath: string) {
  const { memory, setupOptions } = createSandbox();
  const options = {
    ...setupOptions,
    executablePath
  };
  return {
    memory,
    options,
    set: (isEnabled: boolean) =>
      setStartWithWindows({
        isEnabled,
        options
      })
  };
}

test("ST-1 packaged means Windows owns the switch and set writes nothing", () => {
  const { memory, options, set } = setup(PACKAGED);
  assert.equal(isStartManagedByWindows(options), true);
  assert.equal(set(true), false);
  assert.deepEqual(memory.calls, []);
});

test("ST-2 unpackaged writes the Run value named after the display name with the tray command", () => {
  const { memory, options, set } = setup(PLAIN);
  assert.equal(isStartManagedByWindows(options), false);
  set(true);
  assert.equal(memory.registry.readValue(RUN_KEY, "Cyber Journeys"), String.raw`"D:\apps\cyber-journeys.exe" tray`);
});

test("ST-3 enabled is the value existing, and turning off deletes it", () => {
  const { options, set } = setup(PLAIN);
  assert.equal(isStartWithWindowsEnabled(options), false);
  set(true);
  assert.equal(isStartWithWindowsEnabled(options), true);
  set(false);
  assert.equal(isStartWithWindowsEnabled(options), false);
});

test("ST-4 set returns the read-back state and rewrites a stale command", () => {
  const { memory, set } = setup(PLAIN);
  memory.registry.setValue(RUN_KEY, "Cyber Journeys", "old");
  assert.equal(set(true), true);
  assert.equal(memory.registry.readValue(RUN_KEY, "Cyber Journeys"), String.raw`"D:\apps\cyber-journeys.exe" tray`);
  assert.equal(set(false), false);
});
