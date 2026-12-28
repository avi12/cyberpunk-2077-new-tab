import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { test } from "node:test";

import { frame } from "#src/core/native-message.ts";
import { askRegisteredHostVersion } from "#src/setup/registered-host.ts";
import type { AskOptions, HostCommand, HostProcess } from "#src/setup/registered-host.ts";

import { createSandbox } from "./setup-fixtures.ts";

function setup(launcherName = "host.exe") {
  const { root, setupOptions, writeFile } = createSandbox();
  const launcher = join(root, launcherName);
  const manifestPath = join(root, "manifest.json");
  writeFile(launcher);
  writeFile(manifestPath, JSON.stringify({ path: launcher }));
  return {
    root,
    launcher,
    manifestPath,
    writeFile,
    ask: (options: AskOptions = {}) =>
      askRegisteredHostVersion({
        manifestPath,
        options: {
          ...setupOptions,
          ...options
        }
      })
  };
}

/** A host that answers whatever it is sent with `answer`, or never */
function fakeHost(answer?: Buffer) {
  const commands: HostCommand[] = [];
  const written: Buffer[] = [];
  const state = { isKilled: false };
  function spawnHost(command: HostCommand) {
    commands.push(command);
    const stdin = new PassThrough();
    const stdout = new PassThrough();
    stdin.on("data", (chunk: Buffer) => {
      written.push(chunk);

      if (answer) {
        stdout.write(answer);
      }
    });
    const host: HostProcess = {
      stdin,
      stdout,
      kill() {
        state.isKilled = true;
        stdout.end();
        return true;
      },
      once: () => host
    };
    return host;
  }
  return {
    spawnHost,
    commands,
    written,
    state
  };
}

test("SU-12 nothing registered", async () => {
  assert.deepEqual(
    await askRegisteredHostVersion({
      manifestPath: "",
      options: createSandbox().setupOptions
    }),
    { error: "nothing is registered with Edge" }
  );
});

test("SU-12 the manifest is gone", async () => {
  const { ask, manifestPath } = setup();
  rmSync(manifestPath);
  assert.deepEqual(await ask(), { error: "the registered manifest is gone" });
});

test("SU-12 the manifest names no launcher", async () => {
  const { ask, manifestPath, writeFile } = setup();
  writeFile(manifestPath, "{}");
  assert.deepEqual(await ask(), { error: "the registered manifest names no launcher" });
});

test("SU-12 the launcher is gone", async () => {
  const { ask, launcher } = setup();
  rmSync(launcher);
  assert.deepEqual(await ask(), { error: `the launcher it names is gone - ${launcher}` });
});

test("SU-12 spawns the launcher with host, sends a framed version request, reads the version, kills it", async () => {
  const { ask, launcher } = setup();
  const { spawnHost, commands, written, state } = fakeHost(frame(JSON.stringify({ version: "9.9.9" })));
  assert.deepEqual(await ask({ spawnHost }), { version: "9.9.9" });
  assert.deepEqual(commands, [
    {
      file: launcher,
      args: ["host"],
      isVerbatim: false
    }
  ]);
  assert.deepEqual(Buffer.concat(written), frame('{"kind":"version"}'));
  assert.equal(state.isKilled, true);
});

test("SU-12 a batch file goes through cmd.exe /c", async () => {
  const { ask, launcher } = setup("host.CMD");
  const { spawnHost, commands } = fakeHost(frame(JSON.stringify({ version: "1" })));
  await ask({ spawnHost });
  assert.deepEqual(commands, [
    {
      file: "cmd.exe",
      args: ["/c", `""${launcher}""`],
      isVerbatim: true
    }
  ]);
});

test("SU-12 a host that never answers times out and is killed", async () => {
  const { spawnHost, state } = fakeHost();
  const answer = await setup().ask({
    spawnHost,
    timeoutMilliseconds: 40
  });
  assert.deepEqual(answer, { error: "the host did not answer within 40ms" });
  assert.equal(state.isKilled, true);
});

test("SU-12 answers that are empty, not JSON or without a version", async () => {
  const { ask } = setup();
  for (const [reply, error] of Object.entries({
    "": "the host answered nothing",
    nope: "the host answered something that is not a message",
    '{"other":1}': "the host answered nothing a version could be read out of"
  })) {
    const answer = await ask({
      spawnHost: fakeHost(frame(reply)).spawnHost,
      timeoutMilliseconds: 200
    });
    assert.deepEqual(answer, { error });
  }
});

test("SU-12 a host that will not start", async () => {
  const answer = await setup().ask({
    spawnHost() {
      throw new Error("spawn");
    }
  });
  assert.deepEqual(answer, { error: "the host would not start" });
});
