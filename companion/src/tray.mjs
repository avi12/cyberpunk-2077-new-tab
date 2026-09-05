/**
 * The resident app. Holding presence is the whole of it - the host answers Edge for exactly as long
 * as this runs - and the tray icon is how a person sees that and ends it.
 *
 * The icon is `tray-view.exe`, built from `tray-view.cs`, and it is the view and nothing more: it
 * renders the menu this hands it and writes back the id of whatever was picked. Every decision,
 * every fact and every label is here. When there is no view to be had the app runs headless rather
 * than not at all, because Edge needs presence and only a person needs an icon.
 *
 * ## The protocol between them, one line each way, UTF-8
 *
 *   node -> view
 *     menu <item>[TAB<item>...]  builds the whole menu; item is id|isEnabled|isChecked|text
 *                                and an item with no id is a separator
 *     text <id> <text>           retitles one item
 *     check <id> 0|1             ticks or unticks one item
 *     notify <title>TAB<body>    a balloon
 *     quit                       hide the icon and exit
 *
 *   view -> node
 *     opening                    the menu is about to show, so what it says can be refreshed first
 *     <id>                       that menu item was picked
 *
 * The label comes last in an item so that it alone may hold the field separator, which is what lets
 * a manifest path be shown exactly as it is.
 *
 * Quitting runs one way whoever asked for it: the view is told to go, and the view being gone is
 * what releases presence and ends the process.
 */

import { APP_DIR } from "./identity.mjs";
import { install, status } from "./install.mjs";
import { log, LOG_PATH } from "./log.mjs";
import { holdPresence } from "./presence.mjs";
import { IS_PACKAGED, isStartWithWindows, setStartWithWindows } from "./startup.mjs";
import { trayViewPath } from "./tray-view.mjs";
import { APP_NAME, VERSION } from "./version.mjs";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import process from "node:process";
import { createInterface } from "node:readline";

const ITEM_SEPARATOR = "\t";
const FIELD_SEPARATOR = "|";

const MENU_ITEM = {
  status: "status",
  reconnect: "reconnect",
  logs: "logs",
  startup: "startup",
  author: "author",
  quit: "quit"
};

const AUTHOR_URL = "https://avi12.com";

/** Not an item - the menu saying it is about to be shown. */
const MENU_OPENING = "opening";

const COMMAND = {
  menu: "menu",
  text: "text",
  check: "check",
  notify: "notify",
  quit: "quit"
};

/**
 * The mark the extension's icons and the package's tiles are both drawn from. Unpackaged that is the
 * checkout's `.ico`; packaged the payload carries no `.ico`, so the tile image sitting next to
 * `node.exe` stands in. Neither path exists in the other's world, so whichever is there is the one
 * meant, and a missing pair leaves the view on a stock icon.
 */
const ICON_PATHS = [
  join(APP_DIR, "..", "scripts", "cyberpunk-logo.ico"),
  join(dirname(process.execPath), "assets", "Square44x44Logo.targetsize-32.png")
];

function reason(error) {
  return String(error?.message ?? error);
}

/** id, enabled and checked, then the label, which is last so it alone may hold a separator. */
function encodeItem({ id, isEnabled, isChecked, text }) {
  return [id, Number(isEnabled), Number(isChecked), text].join(FIELD_SEPARATOR);
}

const SEPARATOR_ITEM = encodeItem({
  id: "",
  isEnabled: false,
  isChecked: false,
  text: ""
});

/**
 * What `status` prints, in one line. Which manifest Edge points at only says anything when it is not
 * this one, so it is shown when it is the difference and left out when it is not.
 */
function statusLine() {
  const current = status();
  if (current.installed) {
    return "connected to Edge";
  }

  if (!current.registeredManifestPath) {
    return "not connected to Edge - nothing is registered";
  }

  return `not connected to Edge - Edge points at ${current.registeredManifestPath}`;
}

function menuText() {
  return [
    encodeItem({
      id: MENU_ITEM.status,
      isEnabled: false,
      isChecked: false,
      text: statusLine()
    }),
    SEPARATOR_ITEM,
    encodeItem({
      id: MENU_ITEM.reconnect,
      isEnabled: true,
      isChecked: false,
      text: "Reconnect to Edge"
    }),
    encodeItem({
      id: MENU_ITEM.logs,
      isEnabled: true,
      isChecked: false,
      text: "Open logs"
    }),
    encodeItem({
      id: MENU_ITEM.startup,
      isEnabled: true,
      isChecked: isStartingWithWindows,
      text: "Start with Windows"
    }),
    SEPARATOR_ITEM,
    encodeItem({
      id: MENU_ITEM.author,
      isEnabled: true,
      isChecked: false,
      text: "Author: Avi"
    }),
    SEPARATOR_ITEM,
    encodeItem({
      id: MENU_ITEM.quit,
      isEnabled: true,
      isChecked: false,
      text: "Quit"
    })
  ].join(ITEM_SEPARATOR);
}

const presence = await holdPresence({ onStopRequested: quit });
if (!presence.isHeld) {
  // Someone launched it twice, which is an ordinary thing to do and not worth a second icon.
  process.exit(0);
}

log(`tray started - ${APP_NAME} ${VERSION}`);

/**
 * Read once and then remembered. Reading it costs a process, the menu asks for it every time it
 * opens, and the only thing that moves it while the app is running is the app itself - so it is
 * written back here rather than read back from the registry.
 */
let isStartingWithWindows = isStartWithWindows();

const trayView = startView();

function write(line) {
  trayView.stdin.write(`${line}\n`);
}

function setText({ id, text }) {
  write(`${COMMAND.text} ${id} ${text}`);
}

function setChecked({ id, isChecked }) {
  write(`${COMMAND.check} ${id} ${Number(isChecked)}`);
}

function notify({ title, body }) {
  write(`${COMMAND.notify} ${title}${ITEM_SEPARATOR}${body}`);
}

/**
 * Asking the registry costs a process, so it is asked when someone is about to read the answer and
 * not on a clock nobody is watching.
 */
function refresh() {
  setText({
    id: MENU_ITEM.status,
    text: statusLine()
  });
}

/**
 * The same work the package's `Reconnect` entry point does, for the same reason: an update moves the
 * app, and the launcher Edge was pointed at no longer points anywhere. Which shape to write is the
 * one thing it must not guess, so it is read off where the app is running from.
 */
function reconnect() {
  try {
    const installed = install({ packaged: IS_PACKAGED });
    log(`reconnected to Edge - ${installed.hostEntry}`);
    notify({
      title: "Reconnected to Edge",
      body: "an open new tab picks it up within a few seconds"
    });
  } catch (error) {
    log(`could not reconnect - ${reason(error)}`);
    notify({
      title: "Could not reconnect",
      body: reason(error)
    });
  }

  refresh();
}

/**
 * Handing a file, a folder or a link to the shell, which is the one thing that knows what opens it.
 *
 * Explorer parses its own command line rather than the arguments it was given, and `/select,` only
 * survives that quoted exactly this way. Nothing here is waited on or believed in: an argument the
 * shell will not open is a line in the log, never an app that fell over.
 */
function openInShell(argument) {
  const explorer = spawn("explorer.exe", [argument], {
    windowsVerbatimArguments: true,
    detached: true,
    stdio: "ignore",
    windowsHide: true
  });
  explorer.on("error", error => log(`could not open ${argument} - ${reason(error)}`));
  explorer.unref();
}

function openLogs() {
  if (existsSync(LOG_PATH)) {
    openInShell(`/select,"${LOG_PATH}"`);
    return;
  }

  const folder = dirname(LOG_PATH);
  if (existsSync(folder)) {
    openInShell(`"${folder}"`);
    return;
  }

  notify({
    title: "No logs yet",
    body: `nothing has been written to ${LOG_PATH}`
  });
}

function toggleStartup() {
  try {
    isStartingWithWindows = setStartWithWindows(!isStartingWithWindows);
    setChecked({
      id: MENU_ITEM.startup,
      isChecked: isStartingWithWindows
    });
    log(`start with Windows is ${isStartingWithWindows ? "on" : "off"}`);
  } catch (error) {
    log(`could not change start with Windows - ${reason(error)}`);
    notify({
      title: "Could not change that",
      body: reason(error)
    });
  }
}

/** Headless there is nobody to tell, so the app ends here rather than on a view closing. */
function quit() {
  if (!trayView) {
    void stop();

    return;
  }

  write(COMMAND.quit);
}

async function stop() {
  await presence.release();
  log("tray stopped");
  process.exit(0);
}

const ACTIONS = {
  [MENU_OPENING]: refresh,
  [MENU_ITEM.reconnect]: reconnect,
  [MENU_ITEM.logs]: openLogs,
  [MENU_ITEM.startup]: toggleStartup,
  [MENU_ITEM.author]: () => openInShell(`"${AUTHOR_URL}"`),
  [MENU_ITEM.quit]: quit
};

function startView() {
  const viewPath = trayViewPath();
  if (!viewPath) {
    log("running without a tray icon");

    return null;
  }

  const view = spawn(
    viewPath,
    [
      "--icon",
      ICON_PATHS.find(iconPath => existsSync(iconPath)) ?? "",
      "--tooltip",
      `${APP_NAME} ${VERSION}`
    ],
    {
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"]
    }
  );

  // A view that died still leaves its pipe behind, and writing to that pipe throws.
  view.stdin.on("error", () => {});

  // Own properties only: a view gone strange is a stranger, and `constructor` is not a menu item.
  createInterface({ input: view.stdout }).on("line", line => {
    if (!Object.hasOwn(ACTIONS, line)) {
      log(`the tray view said something unexpected - ${line}`);
      return;
    }

    ACTIONS[line]();
  });

  createInterface({ input: view.stderr }).on("line", line => log(`tray view: ${line}`));

  view.on("error", error => {
    log(`the tray view would not start - ${reason(error)}`);
    void stop();
  });
  view.on("close", () => {
    void stop();
  });

  return view;
}

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, quit);
}

if (trayView) {
  write(`${COMMAND.menu} ${menuText()}`);
}
