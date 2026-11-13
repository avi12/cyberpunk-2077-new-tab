import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { COMMAND, commandFrom } from "../../src/cli/command.ts";
import type { Command } from "../../src/cli/command.ts";
import { dispatch } from "../../src/cli/dispatch.ts";
import type { CommandHandler } from "../../src/cli/dispatch.ts";
import { runInstall, runUninstall } from "../../src/cli/install.ts";
import { runInConsole, runStart, runStop } from "../../src/cli/lifecycle.ts";
import { printJourneys, printTips } from "../../src/cli/read.ts";
import { runStatus } from "../../src/cli/status.ts";
import { isOrigin } from "../../src/setup/host-manifest.ts";
import type { InstallState } from "../../src/setup/install.ts";
import type { VersionAnswer } from "../../src/setup/registered-host.ts";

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

function fakePresence({ isRunning = false, canStop = true, canAnswer = true } = {}) {
  const events: string[] = [];
  let isHostRunning = isRunning;
  let onStop: () => void = doNothing;
  return {
    events,
    stopHeld: () => onStop(),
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
    }
  };
}

describe("mode decision (EP-1)", () => {
  test("no arguments is the tray", () => {
    assert.equal(
      commandFrom({
        args: [],
        isOrigin
      }),
      COMMAND.tray
    );
  });

  test("an extension origin is the host", () => {
    assert.equal(
      commandFrom({
        args: ["chrome-extension://abc/"],
        isOrigin
      }),
      COMMAND.host
    );
  });

  test("otherwise the word is the command, exactly", () => {
    assert.equal(
      commandFrom({
        args: ["Status"],
        isOrigin
      }),
      "Status"
    );
    assert.equal(
      commandFrom({
        args: ["status"],
        isOrigin
      }),
      COMMAND.status
    );
  });
});

describe("dispatch", () => {
  function setUp(handler: CommandHandler) {
    const events: string[] = [];
    function recorded(command: string) {
      return () => {
        events.push(`ran ${command}`);
        return 0;
      };
    }

    const handlers: Record<Command, CommandHandler> = {
      [COMMAND.host]: recorded(COMMAND.host),
      [COMMAND.install]: recorded(COMMAND.install),
      [COMMAND.uninstall]: recorded(COMMAND.uninstall),
      [COMMAND.status]: handler,
      [COMMAND.start]: recorded(COMMAND.start),
      [COMMAND.stop]: recorded(COMMAND.stop),
      [COMMAND.tray]: recorded(COMMAND.tray),
      [COMMAND.run]: recorded(COMMAND.run),
      [COMMAND.read]: recorded(COMMAND.read),
      [COMMAND.readTips]: recorded(COMMAND.readTips),
      [COMMAND.profiles]: recorded(COMMAND.profiles)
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
        remove: () => undefined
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

  test("uninstall removes and says so", () => {
    const { lines, output } = collector();
    let isRemoved = false;
    runUninstall({
      output,
      identity: IDENTITY,
      install: {
        perform: () => state(),
        remove() {
          isRemoved = true;
        }
      }
    });
    assert.equal(isRemoved, true);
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
  test("start when running", async () => {
    const { lines, output } = collector();
    const { presence } = fakePresence({ isRunning: true });
    const started: string[] = [];
    const code = await runStart({
      output,
      identity: IDENTITY,
      presence,
      shell: {
        start: ({ executable, argument }) => started.push(`${executable} ${argument}`)
      },
      executablePath: "C:\\app.exe"
    });
    assert.equal(code, 0);
    assert.deepEqual(started, []);
    assert.deepEqual(lines, ["cyber-journeys is already running"]);
  });

  test("start hands the tray word to the shell and waits", async () => {
    const { lines, output } = collector();
    const { presence, events } = fakePresence();
    const started: string[] = [];
    await runStart({
      output,
      identity: IDENTITY,
      presence,
      shell: {
        start: ({ executable, argument }) => started.push(`${executable} ${argument}`)
      },
      executablePath: "C:\\app.exe"
    });
    assert.deepEqual(started, ["C:\\app.exe tray"]);
    assert.deepEqual(events, ["wait true"]);
    assert.deepEqual(lines, ["cyber-journeys is running - Edge is answered again"]);
  });

  test("start that is never answered throws", async () => {
    const { output } = collector();
    const { presence } = fakePresence({ canAnswer: false });
    await assert.rejects(
      runStart({
        output,
        identity: IDENTITY,
        presence,
        shell: {
          start: () => undefined
        },
        executablePath: "C:\\app.exe"
      }),
      /cyber-journeys was started but never answered/
    );
  });

  test("stop when not running", async () => {
    const { lines, output } = collector();
    const { presence } = fakePresence();
    assert.equal(
      await runStop({
        output,
        identity: IDENTITY,
        presence
      }),
      0
    );
    assert.deepEqual(lines, ["cyber-journeys is not running"]);
  });

  test("stop asks, waits for the end and says so", async () => {
    const { lines, output } = collector();
    const { presence, events } = fakePresence({ isRunning: true });
    await runStop({
      output,
      identity: IDENTITY,
      presence
    });
    assert.deepEqual(events, ["stop", "wait false"]);
    assert.deepEqual(lines, ["cyber-journeys has stopped - Edge is told no until it is started again"]);
  });

  test("stop refused and stop that did not end both throw", async () => {
    const { output } = collector();
    await assert.rejects(
      runStop({
        output,
        identity: IDENTITY,
        presence: fakePresence({
          isRunning: true,
          canStop: false
        }).presence
      }),
      /cyber-journeys is running but does not take a stop/
    );
    await assert.rejects(
      runStop({
        output,
        identity: IDENTITY,
        presence: fakePresence({
          isRunning: true,
          canAnswer: false
        }).presence
      }),
      /cyber-journeys took the stop but is still running/
    );
  });

  test("run when another holds presence", async () => {
    const { lines, output } = collector();
    const { presence } = fakePresence({ isRunning: true });
    assert.equal(
      await runInConsole({
        output,
        identity: IDENTITY,
        presence
      }),
      0
    );
    assert.deepEqual(lines, ["cyber-journeys is already running"]);
  });

  test("run holds until a stop arrives, then releases", async () => {
    const { lines, output } = collector();
    const { presence, events, stopHeld } = fakePresence();
    const finished = runInConsole({
      output,
      identity: IDENTITY,
      presence
    });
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

  test("read prints the journeys indented", () => {
    const { lines, output } = collector();
    assert.equal(
      printJourneys({
        output,
        read
      }),
      0
    );
    assert.deepEqual(lines, ['{\n  "ok": true,\n  "journeys": [\n    1\n  ]\n}']);
  });

  test("read-tips prints the tips indented", () => {
    const { lines, output } = collector();
    assert.equal(
      printTips({
        output,
        read
      }),
      0
    );
    assert.deepEqual(lines, ['{\n  "ok": true,\n  "tips": []\n}']);
  });
});
