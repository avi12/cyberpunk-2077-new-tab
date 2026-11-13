import { appendFileSync } from "node:fs";
import { createInterface } from "node:readline";

import { defaultProfile, resolveMenu } from "winui-svelte/tray/menu";

import { runTray } from "../../src/app/tray-session.ts";
import { createPresence } from "../../src/core/presence.ts";
import type { TrayFactory } from "../../src/tray/tray.ts";
import { createSandbox } from "./sandbox.ts";

const EVENTS_FILE = String(process.env["CJ_IT_EVENTS"]);
const sandbox = createSandbox({
  existing: {
    root: String(process.env["CJ_IT_ROOT"]),
    keyPrefix: String(process.env["CJ_IT_KEY_PREFIX"]),
    pipeName: String(process.env["CJ_IT_PIPE"])
  }
});
let menu: Parameters<TrayFactory>[0]["menu"] = [];

function record(line: string) {
  appendFileSync(EVENTS_FILE, `${line}\n`);
}

const commands = createInterface({ input: process.stdin });
commands.on("line", line => {
  const found = resolveMenu({
    items: menu,
    profile: defaultProfile({ level: "full" })
  }).find(candidate => candidate.id === line);
  const isSelectable = found && "select" in found;
  if (isSelectable) {
    found.select();
  }
});

const EXIT_CODE = await runTray({
  options: {
    ...sandbox.trayOptions(),
    presence: createPresence({ pipeName: sandbox.pipeName }),
    createTray(options) {
      menu = options.menu;
      record("icon");
      return {
        notify: balloon => record(`balloon ${balloon.title}`),
        remove: () => record("removed")
      };
    }
  }
});
commands.close();
record(`ended ${EXIT_CODE}`);
