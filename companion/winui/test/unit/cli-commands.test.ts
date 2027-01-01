import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { COMMAND, commandFrom } from "#src/cli/command.ts";
import type { Command } from "#src/cli/command.ts";
import { dispatch } from "#src/cli/dispatch.ts";
import type { CommandHandler } from "#src/cli/dispatch.ts";
import { runInstall, runUninstall } from "#src/cli/install.ts";
import { runInConsole, runStart, runStop } from "#src/cli/lifecycle.ts";
import { printJourneys, printTips } from "#src/cli/read.ts";
import { runStatus } from "#src/cli/status.ts";
import { isOrigin } from "#src/setup/host-manifest.ts";
import type { InstallState } from "#src/setup/install.ts";
import type { VersionAnswer } from "#src/setup/registered-host.ts";
import type { ShellPort } from "#src/tray/ports.ts";

const IDENTITY = {
  appName: "cyber-journeys",
  version: "1.2.3",
  isStoreBuild: false
};

function doNothing() {}

function collector() {
  const lines: string[] = [];
  return {
    lines,
    output: {
      line: (text: string) => lines.push(text)
    }
  };
}

function state(overrides: Partial<InstallState> = {}) {
  const value: InstallState = {
    isInstalled: true,
    registeredManifestPath: "C:\\m.json",
    manifestPath: "C:\\m.json",
    hostEntry: "C:\\host.exe",
    isPackaged: false,
    extensionId: "abc",
    describe: () => "connected to Edge",
    ...overrides
  };
  return value;
}

describe("mode decision (EP-1)", () => {
  for (const { name, args, command } of [
    {
      name: "no arguments is the tray",
      args: [],
      command: COMMAND.TRAY
    },
    {
      name: "an extension origin is the host",
      args: ["chrome-extension://abc/"],
      command: COMMAND.HOST
    },
    {
      name: "otherwise the word is the command",
      args: ["status"],
      command: COMMAND.STATUS
    },
    {
      name: "the word is kept exactly",
      args: ["Status"],
      command: "Status"
    }
  ]) {
    test(name, () => {
      assert.equal(
        commandFrom({
          args,
          isOrigin
        }),
        command
      );
    });
  }
});

describe("dispatch", () => {
  function setUp(handler: CommandHandler) {
    const events: string[] = [];
    function runAnother() {
      return assert.fail("another command ran");
    }

    const handlers: Record<Command, CommandHandler> = {
      [COMMAND.HOST]: runAnother,
      [COMMAND.INSTALL]: runAnother,
      [COMMAND.UNINSTALL]: runAnother,
      [COMMAND.STATUS]: handler,
      [COMMAND.START]: runAnother,
      [COMMAND.STOP]: runAnother,
      [COMMAND.TRAY]: runAnother,
      [COMMAND.RUN]: runAnother,
      [COMMAND.READ]: runAnother,
      [COMMAND.READ_TIPS]: runAnother,
      [COMMAND.PROFILES]: runAnother
    };
    return {
      events,
      run: (args: string[]) =>
        dispatch({
          args,
          handlers,
          report: {
            finish: title => events.push(`finish ${title}`),
            failure: ({ title, message }) => events.push(`failure ${title}: ${message}`)
          },
          appName: IDENTITY.appName,
          log: message => events.push(`log ${message}`),
          isOrigin
        })
    };
  }

  test("an unknown command lists the commands in order and exits 1 (EP-2)", async () => {
    const { events, run } = setUp(() => 0);
    assert.equal(await run(["frobnicate"]), 1);
    assert.deepEqual(events, [
      'failure cyber-journeys: unknown command "frobnicate" - expected one of: ' +
        "host, install, uninstall, status, start, stop, tray, run, read, read-tips, profiles"
    ]);
  });

  test("a command runs and finishes the report", async () => {
    const { events, run } = setUp(() => 0);
    assert.equal(await run(["status"]), 0);
    assert.deepEqual(events, ["finish cyber-journeys"]);
  });

  test("a thrown error is logged and reported, exit 1 (EP-3)", async () => {
    const { events, run } = setUp(() => {
      throw new Error("boom");
    });
    assert.equal(await run(["status"]), 1);
    assert.deepEqual(events, ["log status failed - boom", "failure cyber-journeys: boom"]);
  });

  test("a rejected promise is the same", async () => {
    const { events, run } = setUp(() => Promise.reject(new Error("late")));
    assert.equal(await run(["status"]), 1);
    assert.deepEqual(events, ["log status failed - late", "failure cyber-journeys: late"]);
  });
});

describe("install and uninstall (EP-4, EP-5)", () => {
  test("install prints the five lines and passes every --extension-id", () => {
    const { lines, output } = collector();
    const seen: string[][] = [];
    const code = runInstall({
      args: ["install", "--extension-id", "aaa", "--extension-id", "bbb", "--extension-id"],
      output,
      identity: IDENTITY,
      install: {
        perform(ids) {
          seen.push(ids);
          return state({ isPackaged: true });
        },
        remove: () => Promise.resolve()
      }
    });
    assert.equal(code, 0);
    assert.deepEqual(seen, [["aaa", "bbb"]]);
    assert.deepEqual(lines, [
      "cyber-journeys 1.2.3 is connected to Edge",
      "  manifest  : C:\\m.json",
      "  host      : C:\\host.exe",
      "  packaged  : yes",
      "  extension : abc",
      "an open new tab picks it up within a few seconds - no restart"
    ]);
  });

  test("uninstall removes and says so once that is done", async () => {
    const { lines, output } = collector();
    const { promise: removed, resolve: finishRemoval } = Promise.withResolvers<void>();
    const code = runUninstall({
      output,
      identity: IDENTITY,
      install: {
        perform: () => state(),
        remove: () => removed
      }
    });
    assert.deepEqual(lines, []);
    finishRemoval();
    assert.equal(await code, 0);
    assert.deepEqual(lines, ["cyber-journeys is disconnected from Edge"]);
  });
});

describe("status (EP-6)", () => {
  async function status({
    install = state(),
    isRunning = true,
    answer = { version: "1.2.3" },
    isStoreBuild = false
  }: {
    install?: InstallState;
    isRunning?: boolean;
    answer?: VersionAnswer;
    isStoreBuild?: boolean;
  } = {}) {
    const { lines, output } = collector();
    const code = await runStatus({
      output,
      identity: {
        ...IDENTITY,
        isStoreBuild
      },
      status: {
        readInstall: () => install,
        isRunning: () => Promise.resolve(isRunning),
        askVersion: () => Promise.resolve(answer)
      }
    });
    return {
      code,
      lines
    };
  }

  test("connected, running, same version: the table and nothing else", async () => {
    const { code, lines } = await status();
    assert.equal(code, 0);
    assert.deepEqual(lines, [
      "cyber-journeys 1.2.3",
      "  connected   : yes - connected to Edge",
      "  app         : running",
      "  manifest    : C:\\m.json",
      "  registered  : C:\\m.json",
      "  host        : C:\\host.exe",
      "  packaged    : no",
      "  extension id: abc",
      "  this build  : 1.2.3",
      "  licence     : not checked - free build",
      "  running host: 1.2.3"
    ]);
  });

  test("not connected hints at install and stops", async () => {
    const { lines } = await status({
      install: state({
        isInstalled: false,
        registeredManifestPath: "",
        describe: () => "not connected to Edge - nothing is registered"
      }),
      answer: {
        error: "nothing registered"
      },
      isRunning: false
    });
    assert.equal(lines.at(-1), 'run "cyber-journeys install" to connect it');
    assert.equal(lines.at(-2), "  running host: not reached - nothing registered");
    assert.equal(lines.at(3), "  manifest    : C:\\m.json");
    assert.equal(lines.at(4), "  registered  : nothing");
    assert.equal(lines.at(1), "  connected   : no - not connected to Edge - nothing is registered");
  });

  test("not running hints at start", async () => {
    const { lines } = await status({ isRunning: false });
    assert.equal(lines.at(-1), 'run "cyber-journeys start" to start it - Edge is told no until then');
  });

  test("a different running host is a heads up, and a Store build says so", async () => {
    const { lines } = await status({
      answer: {
        version: "1.0.0"
      },
      isStoreBuild: true
    });
    assert.equal(lines.at(9), "  licence     : checked against the Store");
    assert.equal(lines.at(-1), "heads up: Edge would spawn 1.0.0, not the 1.2.3 in this folder");
  });
});

describe("start, stop and run (EP-7 to EP-9)", () => {
  function setUp({ isRunning = false, canStop = true, canAnswer = true } = {}) {
    const { lines, output } = collector();
    const events: string[] = [];
    const started: string[] = [];
    let isHostRunning = isRunning;
    let onStop: () => void = doNothing;
    return {
      lines,
      events,
      started,
      stopHeld: () => onStop(),
      options: {
        output,
        identity: IDENTITY,
        presence: {
          isRunning: () => Promise.resolve(isHostRunning),
          requestStop() {
            events.push("stop");
            return Promise.resolve(canStop);
          },
          waitUntilRunning(isWanted: boolean) {
            events.push(`wait ${isWanted}`);
            isHostRunning = isWanted;
            return Promise.resolve(canAnswer);
          },
          hold(stop: () => void) {
            onStop = stop;
            events.push("hold");
            return Promise.resolve(!isHostRunning);
          },
          release: () => events.push("release")
        },
        shell: {
          start: ({ executable, argument }: Parameters<ShellPort["start"]>[0]) =>
            started.push(`${executable} ${argument}`)
        },
        executablePath: "C:\\app.exe"
      }
    };
  }

  test("start when running", async () => {
    const { lines, started, options } = setUp({ isRunning: true });
    assert.equal(await runStart(options), 0);
    assert.deepEqual(started, []);
    assert.deepEqual(lines, ["cyber-journeys is already running"]);
  });

  test("start hands the tray word to the shell and waits", async () => {
    const { lines, events, started, options } = setUp();
    await runStart(options);
    assert.deepEqual(started, ["C:\\app.exe tray"]);
    assert.deepEqual(events, ["wait true"]);
    assert.deepEqual(lines, ["cyber-journeys is running - Edge is answered again"]);
  });

  test("start that is never answered throws", async () => {
    await assert.rejects(
      runStart(setUp({ canAnswer: false }).options),
      /cyber-journeys was started but never answered/
    );
  });

  test("stop when not running", async () => {
    const { lines, options } = setUp();
    assert.equal(await runStop(options), 0);
    assert.deepEqual(lines, ["cyber-journeys is not running"]);
  });

  test("stop asks, waits for the end and says so", async () => {
    const { lines, events, options } = setUp({ isRunning: true });
    await runStop(options);
    assert.deepEqual(events, ["stop", "wait false"]);
    assert.deepEqual(lines, ["cyber-journeys has stopped - Edge is told no until it is started again"]);
  });

  test("stop refused and stop that did not end both throw", async () => {
    const refused = setUp({
      isRunning: true,
      canStop: false
    });
    await assert.rejects(runStop(refused.options), /cyber-journeys is running but does not take a stop/);
    const unanswered = setUp({
      isRunning: true,
      canAnswer: false
    });
    await assert.rejects(runStop(unanswered.options), /cyber-journeys took the stop but is still running/);
  });

  test("run when another holds presence", async () => {
    const { lines, options } = setUp({ isRunning: true });
    assert.equal(await runInConsole(options), 0);
    assert.deepEqual(lines, ["cyber-journeys is already running"]);
  });

  test("run holds until a stop arrives, then releases", async () => {
    const { lines, events, stopHeld, options } = setUp();
    const finished = runInConsole(options);
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(lines, ['cyber-journeys 1.2.3 is running - "cyber-journeys stop" ends it']);
    stopHeld();
    assert.equal(await finished, 0);
    assert.deepEqual(events, ["hold", "release"]);
    assert.equal(lines.at(-1), "cyber-journeys has stopped");
  });
});

describe("read and read-tips (EP-10, EP-11)", () => {
  const read = {
    journeys: () => ({ toJson: () => '{"ok":true,"journeys":[1]}' }),
    tips: () => ({ toJson: () => '{"ok":true,"tips":[]}' })
  };

  for (const { name, print, text } of [
    {
      name: "read prints the journeys indented",
      print: printJourneys,
      text: '{\n  "ok": true,\n  "journeys": [\n    1\n  ]\n}'
    },
    {
      name: "read-tips prints the tips indented",
      print: printTips,
      text: '{\n  "ok": true,\n  "tips": []\n}'
    }
  ]) {
    test(name, () => {
      const { lines, output } = collector();
      assert.equal(
        print({
          output,
          read
        }),
        0
      );
      assert.deepEqual(lines, [text]);
    });
  }
});
