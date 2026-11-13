import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { defaultProfile, resolveMenu } from "winui-svelte/tray/menu";

import type { Balloon, ProfileEntry } from "../../src/tray/ports.ts";
import { startTray } from "../../src/tray/tray.ts";
import type { TrayFactory, TrayOptions } from "../../src/tray/tray.ts";

const IDENTITY = {
  displayName: "Cyber Journeys",
  version: "1.0.0",
  authorUrl: "https://avi12.com",
  executablePath: "C:\\app.exe"
};
function ignore() {}

const LOG_PATH = "C:\\logs\\log.txt";

function setUp({
  isHeld = true,
  isInstalled = true,
  isPackaged = false,
  isConnected = true,
  profileCount = 2,
  hasLogFile = true,
  hasFolder = true,
  installedVersion = "1.0.0",
  isSelfUpdating = false
} = {}) {
  const events: string[] = [];
  const balloons: Balloon[] = [];
  let menu: Parameters<TrayFactory>[0]["menu"] = [];
  let onclick = ignore;
  let onStop = ignore;
  let notifyUpdate: (details: { version: string }) => void = ignore;
  const profiles: ProfileEntry[] = Array.from({ length: profileCount }, (_, index) => ({
    directory: `P${index}`,
    name: `N${index}`
  }));
  const options: TrayOptions = {
    presence: {
      hold(stop) {
        onStop = stop;
        events.push("hold");
        return Promise.resolve(isHeld);
      },
      release: () => events.push("release")
    },
    install: {
      read: () => ({
        isInstalled,
        isPackaged,
        describe: () => "state"
      }),
      tryPerform: () => ({
        isConnected,
        detail: "detail"
      })
    },
    startup: {
      isEnabled: () => false,
      isManagedByWindows: () => false,
      set: isEnabled => isEnabled
    },
    profiles: {
      list: () => profiles,
      isChoosable: list => list.length > 1,
      settle: () => "",
      write() {},
      clear() {},
      watch: () => ({ close: () => events.push("unwatch") })
    },
    log: {
      write: message => events.push(`log:${message}`),
      filePath: () => LOG_PATH
    },
    shell: {
      start: ({ executable, argument }) => events.push(`start:${executable} ${argument}`),
      open: target => events.push(`open:${target}`),
      reveal: target => events.push(`reveal:${target}`)
    },
    runtime: {
      canUpdateItself: isSelfUpdating,
      requestUpdateCheck() {
        events.push("check");
        return Promise.resolve();
      },
      onUpdateAvailable(listener) {
        notifyUpdate = listener;
        return () => events.push("unlisten");
      },
      reload: () => events.push("reload"),
      prune() {
        events.push("prune");
        return Promise.resolve();
      },
      installedVersion: () => Promise.resolve(installedVersion),
      takeOverFromPackage: () => events.push("takeover"),
      fileExists: () => hasLogFile,
      directoryExists: () => hasFolder
    },
    identity: IDENTITY,
    iconPath: "C:\\assets\\companion.ico",
    quit: () => events.push("quit"),
    createTray(trayOptions) {
      events.push(`icon:${trayOptions.tooltip}`);
      menu = trayOptions.menu;
      onclick = trayOptions.onclick;
      return {
        notify: balloon => balloons.push(balloon),
        remove: () => events.push("remove")
      };
    },
    scheduler: {
      repeat({ run, firstMilliseconds, everyMilliseconds }) {
        events.push(`schedule:${firstMilliseconds}:${everyMilliseconds}`);
        run();
        return { stop: () => events.push("unschedule") };
      }
    }
  };

  function lines() {
    return resolveMenu({
      items: menu,
      profile: defaultProfile({ level: "full" })
    });
  }

  function pick(id: string) {
    const line = lines().find(candidate => candidate.id === id);
    assert.ok(line && "select" in line);
    line.select();
  }

  return {
    options,
    events,
    balloons,
    pick,
    lines,
    profiles,
    announceUpdate: (version: string) => notifyUpdate({ version }),
    click: () => onclick(),
    stop: () => onStop()
  };
}

describe("the tray", () => {
  test("start order, tooltip and stop", async () => {
    const { options, events, stop } = setUp();
    await startTray(options);
    assert.deepEqual(events.slice(0, 3), ["log:tray started - Cyber Journeys 1.0.0", "hold", "icon:Cyber Journeys"]);
    stop();
    assert.deepEqual(events.slice(3), ["unwatch", "release", "remove", "log:tray stopped", "quit"]);
  });

  test("a second tray exits silently", async () => {
    const { options, events } = setUp({ isHeld: false });
    const tray = await startTray(options);
    assert.equal(tray.isRunning, false);
    assert.ok(!events.some(event => event.startsWith("icon")));
  });

  test("a stop that arrives right after the hold is handled", async () => {
    const setup = setUp();
    const hold = setup.options.presence.hold;
    setup.options.presence.hold = async stop => {
      const isHeld = await hold(stop);
      stop();
      return isHeld;
    };
    await startTray(setup.options);
    assert.ok(setup.events.includes("quit"));
  });

  test("a left click opens the picker once", async () => {
    const { options, events, click } = setUp();
    await startTray(options);
    click();
    assert.deepEqual(
      events.filter(event => event.startsWith("start:")),
      ["start:C:\\app.exe profiles"]
    );
  });

  test("with one profile the picker is not reachable: no window and no balloon", async () => {
    const { options, balloons, events, lines, click } = setUp({ profileCount: 1 });
    await startTray(options);
    assert.equal(
      lines().some(line => line.id === "profiles"),
      false
    );
    click();
    assert.deepEqual(balloons, []);
    assert.deepEqual(
      events.filter(event => event.startsWith("start:")),
      []
    );
  });

  test("the profiles row follows the profiles Edge has while the tray is up", async () => {
    const { options, lines, profiles } = setUp({ profileCount: 2 });
    await startTray(options);
    function isOffered() {
      return lines().some(line => line.id === "profiles");
    }
    assert.equal(isOffered(), true);
    profiles.pop();
    assert.equal(isOffered(), false);
    profiles.push({
      directory: "P9",
      name: "N9"
    });
    assert.equal(isOffered(), true);
  });

  test("reconnect success and failure", async () => {
    const good = setUp();
    await startTray(good.options);
    good.pick("reconnect");
    assert.ok(good.events.includes("log:reconnected to Edge - detail"));
    assert.deepEqual(good.balloons[0], {
      title: "Reconnected to Edge",
      body: "an open new tab picks it up within a few seconds"
    });
    const bad = setUp({ isConnected: false });
    await startTray(bad.options);
    bad.pick("reconnect");
    assert.ok(bad.events.includes("log:could not reconnect to Edge - detail"));
    assert.deepEqual(bad.balloons[0], {
      title: "Could not reconnect to Edge",
      body: "detail"
    });
  });

  test("connects on startup only when needed", async () => {
    const { options, events, balloons } = setUp({ isInstalled: false });
    await startTray(options);
    assert.ok(events.includes("log:connected to Edge on startup - detail"));
    assert.deepEqual(balloons[0], {
      title: "Connected to Edge",
      body: "open a new tab - it fills itself in within a few seconds"
    });
    const quiet = setUp();
    await startTray(quiet.options);
    assert.equal(quiet.balloons.length, 0);
  });

  test("a failed startup connection is logged and shown", async () => {
    const { options, events, balloons } = setUp({
      isInstalled: false,
      isConnected: false
    });
    await startTray(options);
    assert.ok(events.includes("log:could not connect to Edge on startup - detail"));
    assert.equal(balloons[0]?.title, "Could not connect to Edge");
  });

  test("open logs reveals, opens the folder, or says there are none", async () => {
    const reveal = setUp();
    await startTray(reveal.options);
    reveal.pick("logs");
    assert.ok(reveal.events.includes(`reveal:${LOG_PATH}`));
    const folder = setUp({ hasLogFile: false });
    await startTray(folder.options);
    folder.pick("logs");
    assert.ok(folder.events.includes("open:C:\\logs"));
    const none = setUp({
      hasLogFile: false,
      hasFolder: false
    });
    await startTray(none.options);
    none.pick("logs");
    assert.deepEqual(none.balloons[0], {
      title: "No logs yet",
      body: `nothing has been written to ${LOG_PATH}`
    });
  });

  test("start with Windows toggles and logs, and a failure is shown", async () => {
    const { options, events, pick, balloons } = setUp();
    await startTray(options);
    pick("startup");
    assert.ok(events.includes("log:start with Windows is on"));
    options.startup.set = () => {
      throw new Error("denied");
    };
    pick("startup");
    assert.ok(events.includes("log:could not change start with Windows - denied"));
    assert.deepEqual(balloons[0], {
      title: "Could not change that",
      body: "denied"
    });
  });

  test("a managed startup row opens the Windows settings", async () => {
    const { options, events, pick } = setUp();
    options.startup.isManagedByWindows = () => true;
    await startTray(options);
    pick("startup");
    assert.ok(events.includes("open:ms-settings:startupapps"));
  });

  test("a packaged app checks for updates and takes over when the version differs", async () => {
    const setup = setUp({
      isPackaged: true,
      installedVersion: "2.0.0"
    });
    await startTray(setup.options);
    assert.ok(setup.events.includes(`schedule:120000:21600000`));
    await new Promise(resolve => setImmediate(resolve));
    assert.ok(setup.events.includes("takeover"));
    const unpackaged = setUp();
    await startTray(unpackaged.options);
    assert.ok(!unpackaged.events.some(event => event.startsWith("schedule")));
  });

  test("a self-updating app asks the feed on the same schedule and never asks the package", async () => {
    const setup = setUp({
      isSelfUpdating: true,
      installedVersion: "9.9.9"
    });
    await startTray(setup.options);
    assert.ok(setup.events.includes("prune"));
    assert.ok(setup.events.includes("schedule:120000:21600000"));
    assert.ok(setup.events.includes("check"));
    await new Promise(resolve => setImmediate(resolve));
    assert.ok(!setup.events.includes("takeover"));
  });

  test("an unpacked update reloads into it and ends this tray", async () => {
    const setup = setUp({ isSelfUpdating: true });
    await startTray(setup.options);
    setup.announceUpdate("2.0.0");
    const afterStart = setup.events.slice(setup.events.indexOf("log:version 2.0.0 is unpacked - restarting into it"));
    assert.equal(afterStart[1], "reload");
    assert.ok(afterStart.includes("remove"));
    assert.ok(afterStart.includes("quit"));
    assert.ok(afterStart.includes("unlisten"));
  });
});
