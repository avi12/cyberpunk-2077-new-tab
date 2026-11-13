import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { after, afterEach, describe, test } from "node:test";

import { defaultProfile, resolveMenu } from "winui-svelte/tray/menu";

import { IDENTITY } from "../../src/core/identity.ts";
import { createPresence } from "../../src/core/presence.ts";
import type { Balloon } from "../../src/tray/ports.ts";
import { startTray } from "../../src/tray/tray.ts";
import type { TrayFactory } from "../../src/tray/tray.ts";
import { createSandbox, EDGE_KEY, isSandboxKeyGone, queryRegistry, RUN_KEY } from "./sandbox.ts";

const MARKER_SCRIPT = path.join(import.meta.dirname, "marker-script.ts");
const CHILD_SCRIPT = path.join(import.meta.dirname, "tray-child.ts");
const WAIT_MILLISECONDS = 15_000;
const POLL_MILLISECONDS = 100;
const NODE_FLAGS = ["--disable-warning=ExperimentalWarning"];
const EXPLORER = "explorer.exe";
const MANIFEST_NAME = `${IDENTITY.hostName}.json`;
const MANIFEST_DESCRIPTION = "Reads Edge's local Copilot Journeys and tips for the Cyberpunk 2077 new tab";

type Sandbox = ReturnType<typeof createSandbox>;

const sandboxes: Sandbox[] = [];
const stops: (() => void)[] = [];
const keyPrefixes: string[] = [];

async function until(probe: () => boolean) {
  const deadline = Date.now() + WAIT_MILLISECONDS;
  while (Date.now() < deadline) {
    if (probe()) {
      return;
    }

    await new Promise(resolve => setTimeout(resolve, POLL_MILLISECONDS));
  }

  throw new Error("timed out");
}

function newSandbox(options: Parameters<typeof createSandbox>[0] = {}) {
  const sandbox = createSandbox(options);
  sandboxes.push(sandbox);
  return sandbox;
}

function spawned(sandbox: Sandbox) {
  return sandbox.spawns.map(({ file, args }) => ({
    file,
    args
  }));
}

function ignore() {}

async function runTrayIn({
  sandbox,
  picker
}: {
  sandbox: Sandbox;
  picker?: {
    launcher: string;
    pickerEntry: string;
  };
}) {
  const balloons: Balloon[] = [];
  let menu: Parameters<TrayFactory>[0]["menu"] = [];
  let click = ignore;
  const presence = createPresence({ pipeName: sandbox.pipeName });
  const tray = await startTray({
    ...sandbox.trayOptions(picker ?? {}),
    presence,
    quit: () => undefined,
    scheduler: {
      repeat: () => ({ stop: () => undefined })
    },
    createTray(options) {
      menu = options.menu;
      click = options.onclick;
      return {
        notify: balloon => balloons.push(balloon),
        remove: () => undefined
      };
    }
  });
  stops.push(() => tray.remove());

  function lines() {
    return resolveMenu({
      items: menu,
      profile: defaultProfile({ level: "full" })
    });
  }

  function line(id: string) {
    return lines().find(candidate => candidate.id === id);
  }

  function pick(id: string) {
    const found = line(id);
    assert.ok(found && "select" in found, `no selectable line ${id}`);
    found.select();
  }

  function logLines() {
    const file = path.join(sandbox.appData, "companion.log");
    return existsSync(file)
      ? readFileSync(file, "utf8")
          .split("\n")
          .filter(text => text.length > 0)
      : [];
  }

  function labelOf(id: string) {
    const found = line(id);
    const hasLabel = found && "label" in found;
    return hasLabel ? found.label : undefined;
  }

  return {
    tray,
    balloons,
    line,
    pick,
    labelOf,
    logLines,
    click: () => click()
  };
}

afterEach(() => {
  for (const stop of stops.splice(0)) {
    stop();
  }

  for (const sandbox of sandboxes.splice(0)) {
    sandbox.cleanUp();
    keyPrefixes.push(sandbox.keyPrefix);
  }
});

after(() => {
  for (const keyPrefix of keyPrefixes) {
    assert.ok(isSandboxKeyGone(keyPrefix), `registry subtree left behind: ${keyPrefix}`);
  }
});

function expectedManifest(sandbox: Sandbox) {
  return `${JSON.stringify(
    {
      name: IDENTITY.hostName,
      description: MANIFEST_DESCRIPTION,
      path: sandbox.executablePath,
      type: "stdio",
      // eslint-disable-next-line @typescript-eslint/naming-convention -- the manifest's own member name
      allowed_origins: [`chrome-extension://${IDENTITY.extensionId}/`]
    },
    null,
    2
  )}\n`;
}

function manifestPathOf(sandbox: Sandbox) {
  return path.join(sandbox.appData, IDENTITY.hostFolder, MANIFEST_NAME);
}

describe("Reconnect to Edge", () => {
  test("the first start connects, and the menu reconnects after the manifest is lost", async () => {
    const sandbox = newSandbox();
    const app = await runTrayIn({ sandbox });
    const manifestPath = manifestPathOf(sandbox);

    assert.equal(readFileSync(manifestPath, "utf8"), expectedManifest(sandbox));
    const registered = queryRegistry({
      keyPrefix: sandbox.keyPrefix,
      key: EDGE_KEY
    });
    assert.ok(registered?.includes(manifestPath), `registry says ${registered}`);
    assert.equal(sandbox.installPort.read().isInstalled, true);
    assert.equal(app.labelOf("status"), "connected to Edge");
    assert.deepEqual(app.balloons, [
      {
        title: "Connected to Edge",
        body: "open a new tab - it fills itself in within a few seconds"
      }
    ]);
    assert.ok(app.logLines().some(text => text.endsWith(`connected to Edge on startup - ${sandbox.executablePath}`)));

    rmSync(manifestPath);
    assert.match(String(app.labelOf("status")), /^not connected to Edge - /u);
    app.pick("reconnect");
    assert.equal(readFileSync(manifestPath, "utf8"), expectedManifest(sandbox));
    assert.equal(app.labelOf("status"), "connected to Edge");
    assert.ok(app.logLines().some(text => text.endsWith(`reconnected to Edge - ${sandbox.executablePath}`)));
    assert.deepEqual(app.balloons.at(-1), {
      title: "Reconnected to Edge",
      body: "an open new tab picks it up within a few seconds"
    });
  });

  test("a start that is already connected writes and says nothing", async () => {
    const sandbox = newSandbox();
    const first = await runTrayIn({ sandbox });
    first.tray.remove();
    const second = await runTrayIn({ sandbox });
    assert.deepEqual(second.balloons, []);
    assert.equal(second.logLines().filter(text => text.includes("connected to Edge on startup")).length, 1);
  });

  test("a failure is logged and shown", async () => {
    const sandbox = newSandbox();
    mkdirSync(sandbox.appData, { recursive: true });
    writeFileSync(path.join(sandbox.appData, IDENTITY.hostFolder), "in the way");
    const app = await runTrayIn({ sandbox });
    const [startupBalloon] = app.balloons;
    assert.equal(startupBalloon?.title, "Could not connect to Edge");
    app.balloons.length = 0;
    app.pick("reconnect");

    const [balloon] = app.balloons;
    assert.equal(balloon?.title, "Could not reconnect to Edge");
    assert.ok(balloon && balloon.body.length > 0);
    assert.ok(app.logLines().some(text => text.includes(`could not reconnect to Edge - ${balloon?.body}`)));
    assert.equal(sandbox.installPort.read().isInstalled, false);
    assert.match(String(app.labelOf("status")), /^not connected to Edge - /u);
  });
});

describe("profiles", () => {
  test("Open and a left click spawn the picker, detached, only with two profiles", async () => {
    const sandbox = newSandbox();
    sandbox.addProfile({
      directory: "Default",
      name: "One"
    });
    sandbox.addProfile({
      directory: "Profile 1",
      name: "Two"
    });
    const markerFile = path.join(sandbox.root, "marker.json");
    process.env["CJ_IT_MARKER"] = markerFile;
    const app = await runTrayIn({
      sandbox,
      picker: {
        launcher: process.execPath,
        pickerEntry: MARKER_SCRIPT
      }
    });
    sandbox.spawns.length = 0;

    assert.equal(app.labelOf("profiles"), "Open");
    app.pick("profiles");
    await until(() => existsSync(markerFile));
    const marker = JSON.parse(readFileSync(markerFile, "utf8"));
    assert.deepEqual(marker.argv.slice(1), [MARKER_SCRIPT, "profiles"]);
    assert.notEqual(marker.pid, process.pid);
    assert.deepEqual(sandbox.spawns, [
      {
        file: process.execPath,
        args: [MARKER_SCRIPT, "profiles"],
        detached: true,
        stdio: "ignore"
      }
    ]);

    rmSync(markerFile);
    app.click();
    await until(() => existsSync(markerFile));
    assert.equal(sandbox.spawns.length, 2);
  });

  test("with one profile the row is hidden and a click starts nothing", async () => {
    const sandbox = newSandbox();
    sandbox.addProfile({
      directory: "Default",
      name: "One"
    });
    const app = await runTrayIn({ sandbox });
    sandbox.spawns.length = 0;
    assert.equal(app.line("profiles"), undefined);
    app.click();
    assert.deepEqual(sandbox.spawns, []);
  });
});

describe("Open logs", () => {
  test("reveals the file, else opens the folder, else says no logs yet", async () => {
    const sandbox = newSandbox();
    const app = await runTrayIn({ sandbox });
    const logPath = path.join(sandbox.appData, "companion.log");
    sandbox.spawns.length = 0;

    app.pick("logs");
    assert.deepEqual(spawned(sandbox), [
      {
        file: EXPLORER,
        args: [`/select,"${logPath}"`]
      }
    ]);

    rmSync(logPath);
    sandbox.spawns.length = 0;
    app.pick("logs");
    assert.deepEqual(spawned(sandbox), [
      {
        file: EXPLORER,
        args: [sandbox.appData]
      }
    ]);

    rmSync(sandbox.appData, {
      recursive: true,
      force: true
    });
    sandbox.spawns.length = 0;
    app.balloons.length = 0;
    app.pick("logs");
    assert.deepEqual(sandbox.spawns, []);
    assert.deepEqual(app.balloons, [
      {
        title: "No logs yet",
        body: `nothing has been written to ${logPath}`
      }
    ]);
  });
});

describe("Start with Windows", () => {
  function runValue(sandbox: Sandbox) {
    return queryRegistry({
      keyPrefix: sandbox.keyPrefix,
      key: RUN_KEY
    });
  }

  test("unpackaged it writes and deletes the Run value and the tick follows", async () => {
    const sandbox = newSandbox();
    const app = await runTrayIn({ sandbox });

    function isChecked() {
      const found = app.line("startup");
      const hasCheck = found && "isChecked" in found;
      return hasCheck ? found.isChecked : undefined;
    }

    assert.equal(app.labelOf("startup"), "Start with Windows");
    assert.equal(isChecked(), false);

    app.pick("startup");
    const written = runValue(sandbox);
    assert.ok(written?.includes(IDENTITY.displayName));
    assert.ok(written?.includes(`"${sandbox.executablePath}" tray`), String(written));
    assert.equal(isChecked(), true);
    assert.ok(app.logLines().some(text => text.endsWith("start with Windows is on")));

    app.pick("startup");
    assert.equal(runValue(sandbox)?.includes(IDENTITY.displayName) ?? false, false);
    assert.equal(isChecked(), false);
    assert.ok(app.logLines().some(text => text.endsWith("start with Windows is off")));
  });

  test("packaged it opens the Windows settings and writes nothing", async () => {
    const sandbox = newSandbox({ isPackaged: true });
    const app = await runTrayIn({ sandbox });
    sandbox.spawns.length = 0;
    assert.equal(app.labelOf("startup"), "Start with Windows…");

    app.pick("startup");
    assert.deepEqual(spawned(sandbox), [
      {
        file: EXPLORER,
        args: ["ms-settings:startupapps"]
      }
    ]);
    assert.equal(runValue(sandbox), undefined);
  });
});

describe("Author, Version and the status line", () => {
  test("Author opens the site through Explorer", async () => {
    const sandbox = newSandbox();
    const app = await runTrayIn({ sandbox });
    sandbox.spawns.length = 0;
    app.pick("author");
    assert.deepEqual(spawned(sandbox), [
      {
        file: EXPLORER,
        args: ["https://avi12.com"]
      }
    ]);
  });

  test("the status and Version lines are greyed and do nothing", async () => {
    const sandbox = newSandbox();
    const app = await runTrayIn({ sandbox });
    const before = {
      logs: app.logLines().length,
      balloons: app.balloons.length,
      spawns: sandbox.spawns.length
    };
    for (const id of ["status", "version"]) {
      const found = app.line(id);
      assert.ok(found && "isEnabled" in found && found.isEnabled === false, id);

      const isSelectable = found && "select" in found;
      if (isSelectable) {
        found.select();
      }
    }

    assert.equal(app.labelOf("version"), `Version: ${IDENTITY.version}`);
    assert.deepEqual(
      {
        logs: app.logLines().length,
        balloons: app.balloons.length,
        spawns: sandbox.spawns.length
      },
      before
    );
  });
});

describe("ending the tray in a real process", () => {
  async function startChild(sandbox: Sandbox) {
    const eventsFile = path.join(sandbox.root, "events.log");
    writeFileSync(eventsFile, "");
    const child = spawn(process.execPath, [...NODE_FLAGS, CHILD_SCRIPT], {
      env: {
        ...process.env,
        CJ_IT_EVENTS: eventsFile,
        CJ_IT_ROOT: sandbox.root,
        CJ_IT_KEY_PREFIX: sandbox.keyPrefix,
        CJ_IT_PIPE: sandbox.pipeName
      },
      stdio: ["pipe", "ignore", "inherit"],
      windowsHide: true
    });
    const ended = new Promise<number | null>(resolve => child.once("exit", code => resolve(code)));
    const probe = createPresence({ pipeName: sandbox.pipeName });
    await until(() => readFileSync(eventsFile, "utf8").includes("icon"));
    assert.equal(await probe.isRunning(), true);
    return {
      child,
      ended,
      probe,
      events: () => readFileSync(eventsFile, "utf8")
    };
  }

  async function assertEnded({ sandbox, run }: { sandbox: Sandbox; run: Awaited<ReturnType<typeof startChild>> }) {
    const code = await Promise.race([
      run.ended,
      new Promise<string>(resolve => setTimeout(() => resolve("still running"), WAIT_MILLISECONDS))
    ]);
    const isStuck = code === "still running";
    if (isStuck) {
      run.child.kill();
    }

    assert.equal(code, 0);
    assert.equal(await run.probe.isRunning(), false);
    assert.ok(run.events().includes("removed"));
    const log = readFileSync(path.join(sandbox.appData, "companion.log"), "utf8");
    assert.ok(log.trimEnd().endsWith("tray stopped"), log);
  }

  test("Quit logs, releases the pipe, removes the icon and ends the process", async () => {
    const sandbox = newSandbox();
    const run = await startChild(sandbox);
    run.child.stdin.write("quit\n");
    await assertEnded({
      sandbox,
      run
    });
  });

  test("the stop word ends it the same way", async () => {
    const sandbox = newSandbox();
    const run = await startChild(sandbox);
    assert.equal(await run.probe.requestStop(), true);
    await assertEnded({
      sandbox,
      run
    });
  });
});
