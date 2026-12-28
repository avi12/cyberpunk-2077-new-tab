import assert from "node:assert/strict";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, test } from "node:test";

import { frame } from "#src/core/native-message.ts";
import { askRegisteredHostVersion } from "#src/setup/registered-host.ts";
import type { HostCommand, HostProcess } from "#src/setup/registered-host.ts";

import { createSandbox, TEST_IDENTITY } from "./setup-fixtures.ts";

const sandboxes: ReturnType<typeof createSandbox>[] = [];

afterEach(() => {
  for (const sandbox of sandboxes.splice(0)) {
    sandbox.cleanup();
  }
});

function setup(launcherName = "host.exe") {
  const sandbox = createSandbox();
  sandboxes.push(sandbox);
  const launcher = join(sandbox.root, launcherName);
  const manifestPath = join(sandbox.root, "manifest.json");
  sandbox.writeFile({
    path: launcher,
    content: ""
  });
  sandbox.writeFile({
    path: manifestPath,
    content: JSON.stringify({ path: launcher })
  });
  return {
    sandbox,
    launcher,
    manifestPath
  };
}

function fakeHost(reply: (written: Buffer) => Buffer | undefined) {
  const commands: HostCommand[] = [];
  const written: Buffer[] = [];
  const state = { isKilled: false };
  function spawnHost(command: HostCommand) {
    commands.push(command);
    const stdin = new PassThrough();
    const stdout = new PassThrough();
    stdin.on("data", (chunk: Buffer) => {
      written.push(chunk);
      const answer = reply(chunk);
      const hasAnswer = answer !== undefined;
      if (hasAnswer) {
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

function options(sandbox: ReturnType<typeof createSandbox>) {
  return {
    env: sandbox.env,
    identity: TEST_IDENTITY
  };
}

test("SU-12 nothing registered", async () => {
  const { sandbox } = setup();
  assert.deepEqual(
    await askRegisteredHostVersion({
      manifestPath: "",
      options: options(sandbox)
    }),
    {
      error: "nothing is registered with Edge"
    }
  );
});

test("SU-12 the manifest is gone", async () => {
  const { sandbox } = setup();
  assert.deepEqual(
    await askRegisteredHostVersion({
      manifestPath: join(sandbox.root, "nope.json"),
      options: options(sandbox)
    }),
    {
      error: "the registered manifest is gone"
    }
  );
});

test("SU-12 the manifest names no launcher", async () => {
  const { sandbox, manifestPath } = setup();
  sandbox.writeFile({
    path: manifestPath,
    content: "{}"
  });
  assert.deepEqual(
    await askRegisteredHostVersion({
      manifestPath,
      options: options(sandbox)
    }),
    {
      error: "the registered manifest names no launcher"
    }
  );
});

test("SU-12 the launcher is gone", async () => {
  const { sandbox, manifestPath } = setup();
  const missing = join(sandbox.root, "missing.exe");
  sandbox.writeFile({
    path: manifestPath,
    content: JSON.stringify({ path: missing })
  });
  assert.deepEqual(
    await askRegisteredHostVersion({
      manifestPath,
      options: options(sandbox)
    }),
    {
      error: `the launcher it names is gone - ${missing}`
    }
  );
});

test("SU-12 spawns the launcher with host, sends a framed version request, reads the version, kills it", async () => {
  const { sandbox, launcher, manifestPath } = setup();
  const host = fakeHost(() => frame(JSON.stringify({ version: "9.9.9" })));
  const answer = await askRegisteredHostVersion({
    manifestPath,
    options: {
      ...options(sandbox),
      spawnHost: host.spawnHost
    }
  });
  assert.deepEqual(answer, { version: "9.9.9" });
  assert.deepEqual(host.commands, [
    {
      file: launcher,
      args: ["host"],
      isVerbatim: false
    }
  ]);
  assert.deepEqual(Buffer.concat(host.written), frame('{"kind":"version"}'));
  assert.equal(host.state.isKilled, true);
});

test("SU-12 a batch file goes through cmd.exe /c", async () => {
  const { sandbox, launcher, manifestPath } = setup("host.CMD");
  const host = fakeHost(() => frame(JSON.stringify({ version: "1" })));
  await askRegisteredHostVersion({
    manifestPath,
    options: {
      ...options(sandbox),
      spawnHost: host.spawnHost
    }
  });
  assert.deepEqual(host.commands, [
    {
      file: "cmd.exe",
      args: ["/c", `""${launcher}""`],
      isVerbatim: true
    }
  ]);
});

test("SU-12 a host that never answers times out and is killed", async () => {
  const { sandbox, manifestPath } = setup();
  const host = fakeHost(() => undefined);
  const answer = await askRegisteredHostVersion({
    manifestPath,
    options: {
      ...options(sandbox),
      spawnHost: host.spawnHost,
      timeoutMilliseconds: 40
    }
  });
  assert.deepEqual(answer, { error: "the host did not answer within 40ms" });
  assert.equal(host.state.isKilled, true);
});

test("SU-12 answers that are empty, not JSON or without a version", async () => {
  const { sandbox, manifestPath } = setup();
  function ask(reply: Buffer | undefined) {
    return askRegisteredHostVersion({
      manifestPath,
      options: {
        ...options(sandbox),
        spawnHost: fakeHost(() => reply).spawnHost,
        timeoutMilliseconds: 200
      }
    });
  }
  assert.deepEqual(await ask(frame("")), { error: "the host answered nothing" });
  assert.deepEqual(await ask(frame("nope")), { error: "the host answered something that is not a message" });
  assert.deepEqual(await ask(frame('{"other":1}')), {
    error: "the host answered nothing a version could be read out of"
  });
});

test("SU-12 a host that will not start", async () => {
  const { sandbox, manifestPath } = setup();
  const answer = await askRegisteredHostVersion({
    manifestPath,
    options: {
      ...options(sandbox),
      spawnHost() {
        throw new Error("spawn");
      }
    }
  });
  assert.deepEqual(answer, { error: "the host would not start" });
});
