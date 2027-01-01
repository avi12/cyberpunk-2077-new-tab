import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { startTray } from "#src/tray/tray.ts";

import { LOG_PATH, setUpTray } from "./tray-fixtures.ts";

async function startedTray(options: Parameters<typeof setUpTray>[0] = {}) {
  const setup = setUpTray(options);
  const tray = await startTray(setup.options);
  return {
    ...setup,
    tray
  };
}

describe("the tray", () => {
  test("start order, tooltip and stop", async () => {
    const { events, stop } = await startedTray();
    assert.deepEqual(events.slice(0, 3), ["log:tray started - Cyber Journeys 1.0.0", "hold", "icon:Cyber Journeys"]);
    stop();
    assert.deepEqual(events.slice(3), ["unwatch", "release", "remove", "log:tray stopped", "quit"]);
  });

  test("a second tray exits silently", async () => {
    const { tray, events } = await startedTray({ isHeld: false });
    assert.equal(tray.isRunning, false);
    assert.ok(!events.some(event => event.startsWith("icon")));
  });

  test("a stop that arrives right after the hold is handled", async () => {
    const setup = setUpTray();
    const hold = setup.options.presence.hold;
    setup.options.presence.hold = async stop => {
      const isHeld = await hold(stop);
      stop();
      return isHeld;
    };
    await startTray(setup.options);
    assert.ok(setup.events.includes("quit"));
  });

  test("a double click opens the picker once", async () => {
    const { events, click } = await startedTray();
    click();
    assert.deepEqual(
      events.filter(event => event.startsWith("start:")),
      ["start:C:\\app.exe profiles"]
    );
  });

  test("with one profile the picker is not reachable: no window and no balloon", async () => {
    const { balloons, events, lines, click } = await startedTray({ profileCount: 1 });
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
    const { lines, profiles } = await startedTray();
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
    const good = await startedTray();
    good.pick("reconnect");
    assert.ok(good.events.includes("log:reconnected to Edge - detail"));
    assert.deepEqual(good.balloons[0], {
      title: "Reconnected to Edge",
      body: "an open new tab picks it up within a few seconds"
    });
    const bad = await startedTray({ isConnected: false });
    bad.pick("reconnect");
    assert.ok(bad.events.includes("log:could not reconnect to Edge - detail"));
    assert.deepEqual(bad.balloons[0], {
      title: "Could not reconnect to Edge",
      body: "detail"
    });
  });

  test("connects on startup only when needed", async () => {
    const { events, balloons } = await startedTray({ isInstalled: false });
    assert.ok(events.includes("log:connected to Edge on startup - detail"));
    assert.deepEqual(balloons[0], {
      title: "Connected to Edge",
      body: "open a new tab - it fills itself in within a few seconds"
    });
    const quiet = await startedTray();
    assert.equal(quiet.balloons.length, 0);
  });

  test("a failed startup connection is logged and shown", async () => {
    const { events, balloons } = await startedTray({
      isInstalled: false,
      isConnected: false
    });
    assert.ok(events.includes("log:could not connect to Edge on startup - detail"));
    assert.equal(balloons[0]?.title, "Could not connect to Edge");
  });

  test("open logs reveals, opens the folder, or says there are none", async () => {
    const reveal = await startedTray();
    reveal.pick("logs");
    assert.ok(reveal.events.includes(`reveal:${LOG_PATH}`));
    const folder = await startedTray({ hasLogFile: false });
    folder.pick("logs");
    assert.ok(folder.events.includes("open:C:\\logs"));
    const none = await startedTray({
      hasLogFile: false,
      hasFolder: false
    });
    none.pick("logs");
    assert.deepEqual(none.balloons[0], {
      title: "No logs yet",
      body: `nothing has been written to ${LOG_PATH}`
    });
  });

  test("start with Windows toggles and logs, and a failure is shown", async () => {
    const { options, events, pick, balloons } = await startedTray();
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

  test("the startup row follows a login entry that something else changes while the tray is up", async () => {
    const { options, events, lines, pick } = setUpTray();
    let isEnabled = true;
    options.startup.isEnabled = () => isEnabled;
    options.startup.set = isWanted => (isEnabled = isWanted);
    await startTray(options);
    function isChecked() {
      return lines().some(line => line.id === "startup" && "isChecked" in line && line.isChecked);
    }
    assert.equal(isChecked(), true);
    isEnabled = false;
    assert.equal(isChecked(), false);
    pick("startup");
    assert.equal(isChecked(), true);
    assert.ok(events.includes("log:start with Windows is on"));
  });

  test("a managed startup row opens the Windows settings", async () => {
    const { options, events, pick } = setUpTray();
    options.startup.isManagedByWindows = () => true;
    await startTray(options);
    pick("startup");
    assert.ok(events.includes("open:ms-settings:startupapps"));
  });

  test("a packaged app checks for updates and takes over when the version differs", async () => {
    const setup = await startedTray({
      isPackaged: true,
      installedVersion: "2.0.0"
    });
    assert.ok(setup.events.includes(`schedule:120000:21600000`));
    await new Promise(resolve => setImmediate(resolve));
    assert.ok(setup.events.includes("takeover"));
    const unpackaged = await startedTray();
    assert.ok(!unpackaged.events.some(event => event.startsWith("schedule")));
  });

  test("a self-updating app asks the feed on the same schedule and never asks the package", async () => {
    const setup = await startedTray({
      isSelfUpdating: true,
      installedVersion: "9.9.9"
    });
    assert.ok(setup.events.includes("prune"));
    assert.ok(setup.events.includes("schedule:120000:21600000"));
    assert.ok(setup.events.includes("check"));
    await new Promise(resolve => setImmediate(resolve));
    assert.ok(!setup.events.includes("takeover"));
  });

  test("an unpacked update reloads into it and ends this tray", async () => {
    const setup = await startedTray({ isSelfUpdating: true });
    setup.announceUpdate("2.0.0");
    const afterStart = setup.events.slice(setup.events.indexOf("log:version 2.0.0 is unpacked - restarting into it"));
    assert.equal(afterStart[1], "reload");
    assert.ok(afterStart.includes("remove"));
    assert.ok(afterStart.includes("quit"));
    assert.ok(afterStart.includes("unlisten"));
  });
});
