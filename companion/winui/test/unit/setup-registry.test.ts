import assert from "node:assert/strict";
import { test } from "node:test";

import { createRegistry } from "../../src/setup/registry.ts";

function runnerFor(output: string | Error) {
  const calls: string[][] = [];
  function run(args: string[]) {
    calls.push(args);

    const isFailure = output instanceof Error;
    if (isFailure) {
      throw output;
    }

    return output;
  }
  return {
    calls,
    registry: createRegistry({ run })
  };
}

test("registry reads a default value out of reg.exe output", () => {
  const { registry, calls } = runnerFor(
    "\r\nHKEY_CURRENT_USER\\Software\\X\r\n    (Default)    REG_SZ    C:\\a b\\m.json\r\n\r\n"
  );
  assert.equal(registry.readDefault("Software\\X"), "C:\\a b\\m.json");
  assert.deepEqual(calls, [["query", "HKCU\\Software\\X", "/ve"]]);
});

test("registry reads an unset default, a missing key and a failure as undefined", () => {
  assert.equal(runnerFor("    (Default)    REG_SZ    (value not set)\r\n").registry.readDefault("k"), undefined);
  assert.equal(runnerFor(new Error("1")).registry.readDefault("k"), undefined);
});

test("registry reads a named value and ignores other names and types", () => {
  const output =
    "HKEY\r\n    Other    REG_SZ    no\r\n    Name.1    REG_SZ    yes\r\n    Dword    REG_DWORD    0x1\r\n";
  assert.equal(runnerFor(output).registry.readValue("k", "Name.1"), "yes");
  assert.equal(runnerFor(output).registry.readValue("k", "Dword"), undefined);
  assert.equal(runnerFor(output).registry.readValue("k", "Name"), undefined);
});

test("registry writes through reg add and tolerates a missing key on delete", () => {
  const { registry, calls } = runnerFor("");
  registry.setDefault("K", "v");
  registry.setValue("K", "n", "d");
  registry.deleteValue("K", "n");
  registry.deleteKey("K");
  assert.deepEqual(calls, [
    ["add", "HKCU\\K", "/ve", "/t", "REG_SZ", "/d", "v", "/f"],
    ["add", "HKCU\\K", "/v", "n", "/t", "REG_SZ", "/d", "d", "/f"],
    ["delete", "HKCU\\K", "/v", "n", "/f"],
    ["delete", "HKCU\\K", "/f"]
  ]);
  assert.doesNotThrow(() => {
    runnerFor(new Error("missing")).registry.deleteKey("K");
  });
  assert.throws(() => {
    runnerFor(new Error("denied")).registry.setDefault("K", "v");
  });
});
