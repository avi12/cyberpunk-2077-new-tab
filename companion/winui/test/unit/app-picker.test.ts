import assert from "node:assert/strict";
import { once } from "node:events";
import net from "node:net";
import { describe, test } from "node:test";

import { createPickerGuard, FOCUS_WORD, PICKER_PIPE_NAME } from "#src/app/picker-guard.ts";
import { isPickerOffered, runPicker } from "#src/app/picker-session.ts";
import { createShell, entryArguments } from "#src/app/shell.ts";
import type { SpawnProcess } from "#src/app/shell.ts";
import type { ProfilesPort } from "#src/tray/ports.ts";

import { cleanUpLater } from "./cleanup.ts";
import { uniquePipeName, waitFor } from "./core-fixtures.ts";

function doNothing() {}

function createGuard(pipeName: string) {
  const guard = createPickerGuard({ pipeName });
  cleanUpLater(() => guard.release());
  return guard;
}

function profilesWith(count: number) {
  const port: ProfilesPort = {
    list: () =>
      Array.from({ length: count }, (_, index) => ({
        directory: `P${index}`,
        name: `N${index}`
      })),
    isChoosable: list => list.length > 1,
    settle: () => "",
    write: () => undefined,
    clear: () => undefined,
    watch: () => undefined
  };
  return port;
}

describe("picker guard (EP-13, EP-14)", () => {
  test("the real pipe is the one named in the plan", () => {
    assert.equal(PICKER_PIPE_NAME, String.raw`\\.\pipe\com.avi12.cyber_journeys.picker`);
    assert.equal(FOCUS_WORD, "focus");
  });

  test("the first claims, the second does not and asks the first to focus", async () => {
    const pipeName = uniquePipeName();
    const first = createGuard(pipeName);
    const second = createGuard(pipeName);
    let focusCount = 0;
    assert.equal(await first.claim(() => focusCount++), true);
    assert.equal(await second.claim(() => undefined), false);
    assert.equal(await second.askFocus(), true);
    assert.equal(await waitFor(() => focusCount > 0), true);
    assert.equal(focusCount, 1);
  });

  test("any other word is not a focus request", async () => {
    const pipeName = uniquePipeName();
    const guard = createGuard(pipeName);
    let focusCount = 0;
    await guard.claim(() => focusCount++);
    const socket = net.connect(pipeName, () => socket.end("hello"));
    await once(socket, "close");
    assert.equal(focusCount, 0);
  });

  test("asking where nothing is held answers false", async () => {
    assert.equal(await createGuard(uniquePipeName()).askFocus(), false);
  });

  test("the pipe is free again after release", async () => {
    const pipeName = uniquePipeName();
    const first = createGuard(pipeName);
    await first.claim(() => undefined);
    first.release();
    const second = createGuard(pipeName);
    assert.equal(await second.claim(() => undefined), true);
  });
});

describe("runPicker", () => {
  function setUp({ count, isOnlyPicker = true }: { count: number; isOnlyPicker?: boolean }) {
    const events: string[] = [];
    const { promise: closed, resolve } = Promise.withResolvers<number>();
    let onFocus: () => void = doNothing;
    return {
      events,
      closeWindow: () => resolve(0),
      requestFocus: () => onFocus(),
      run: () =>
        runPicker({
          profiles: profilesWith(count),
          guard: {
            claim(focus) {
              onFocus = focus;
              events.push("claim");
              return Promise.resolve(isOnlyPicker);
            },
            askFocus() {
              events.push("askFocus");
              return Promise.resolve(true);
            },
            release: () => events.push("release")
          },
          openWindow() {
            events.push("open");
            return {
              focus: () => events.push("focus"),
              closed
            };
          }
        })
    };
  }

  test("one profile: exit 0 with no window and no claim", async () => {
    const { events, run } = setUp({ count: 1 });
    assert.equal(await run(), 0);
    assert.deepEqual(events, []);
    assert.equal(isPickerOffered(profilesWith(0)), false);
    assert.equal(isPickerOffered(profilesWith(2)), true);
  });

  test("two profiles: the window opens, a focus request reaches it, closing ends the run", async () => {
    const { events, run, requestFocus, closeWindow } = setUp({ count: 2 });
    const finished = run();
    await new Promise(resolve => setImmediate(resolve));
    requestFocus();
    closeWindow();
    assert.equal(await finished, 0);
    assert.deepEqual(events, ["claim", "open", "focus", "release"]);
  });

  test("a second launch asks the open picker to focus and exits 0 without a window", async () => {
    const { events, run } = setUp({
      count: 2,
      isOnlyPicker: false
    });
    assert.equal(await run(), 0);
    assert.deepEqual(events, ["claim", "askFocus"]);
  });
});

describe("shell", () => {
  function recorder() {
    const calls: Parameters<SpawnProcess>[0][] = [];
    const shell = createShell({
      log: message => assert.fail(message),
      entry: ["--flag", "main.js"],
      spawnProcess(call) {
        calls.push(call);
        return {
          once: () => undefined,
          unref: () => undefined
        };
      }
    });
    return {
      calls,
      shell
    };
  }

  test("start is detached and carries the entry script and the word", () => {
    const { calls, shell } = recorder();
    shell.start({
      executable: "C:\\node.exe",
      argument: "profiles"
    });
    assert.deepEqual(calls, [
      {
        file: "C:\\node.exe",
        args: ["--flag", "main.js", "profiles"],
        spawnOptions: {
          detached: true,
          stdio: "ignore",
          windowsHide: true
        }
      }
    ]);
  });

  test("a start of the launcher carries only the word, not Node's flags and script", () => {
    const { calls, shell } = recorder();
    shell.start({
      executable: "C:\\app\\cyber-journeys.exe",
      argument: "tray"
    });
    assert.deepEqual(calls[0]?.args, ["tray"]);
  });

  test("open hands a URL to Explorer and reveal selects the file", () => {
    const { calls, shell } = recorder();
    shell.open("ms-settings:startupapps");
    shell.reveal("C:\\a b\\companion.log");
    assert.deepEqual(
      calls.map(call => [call.file, call.args]),
      [
        ["explorer.exe", ["ms-settings:startupapps"]],
        ["explorer.exe", ['/select,"C:\\a b\\companion.log"']]
      ]
    );
  });

  test("a spawn that throws is a log line, not a crash", () => {
    const logged: string[] = [];
    const shell = createShell({
      log: message => logged.push(message),
      entry: [],
      spawnProcess() {
        throw new Error("no such file");
      }
    });
    shell.open("https://avi12.com");
    assert.deepEqual(logged, ["could not start https://avi12.com - no such file"]);
  });

  test("only Node needs the script in front of the word", () => {
    assert.deepEqual(
      entryArguments({
        executablePath: "C:\\app\\cyber-journeys.exe",
        argv: ["a", "profiles"]
      }),
      []
    );
    assert.deepEqual(
      entryArguments({
        executablePath: "C:\\Program Files\\nodejs\\Node.exe",
        argv: ["node", "C:\\app\\main.js"]
      }).at(-1),
      "C:\\app\\main.js"
    );
  });
});
