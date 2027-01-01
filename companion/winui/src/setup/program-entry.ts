import { install, uninstall } from "winui-svelte/updater";

import type { PresenceClient } from "#src/core/presence.ts";

import { resolveContext } from "./context.ts";
import type { SetupOptions } from "./context.ts";
import { remove } from "./install.ts";
import { stopRunning } from "./runtime.ts";
import { selfUpdateSource } from "./self-update.ts";

const PUBLISHER = "avi12";

type ProgramEntryOptions = SetupOptions & {
  installProgram?: typeof install;
  uninstallProgram?: typeof uninstall;
};

function entryOf(options: SetupOptions) {
  const context = resolveContext(options);
  const source = selfUpdateSource({
    identity: context.identity,
    env: context.env
  });
  return {
    context,
    root: source?.root
  };
}

/**
 * Makes a per-user standalone install a program of Windows: its Add or remove programs entry and Start menu shortcut,
 * both pointing at the launcher in the install root, so an update never moves them; safe to repeat after an update, and
 * a build with no update feed (a dev run, a test) is not an installed program and writes nothing
 */
export function registerProgram({ installProgram = install, ...options }: ProgramEntryOptions = {}) {
  const { context, root } = entryOf(options);
  if (!root) {
    return false;
  }

  installProgram({
    id: context.identity.appName,
    displayName: context.identity.displayName,
    publisher: PUBLISHER,
    version: context.identity.version,
    root,
    launcher: context.executablePath
  });
  return true;
}

/**
 * Takes the program out of Windows and deletes the install root a few seconds later from a detached command; call it
 * after the app's own cleanup (Edge's registration, the login entry), because it is the last thing that runs
 */
export function unregisterProgram({ uninstallProgram = uninstall, ...options }: ProgramEntryOptions = {}) {
  const { context, root } = entryOf(options);
  if (!root) {
    return false;
  }

  uninstallProgram({
    id: context.identity.appName,
    displayName: context.identity.displayName,
    root
  });
  return true;
}

/**
 * The whole uninstall. The running tray is stopped first: it would keep the install root locked, and its next ping
 * would write an install ID back; one that will not stop does not hold the uninstall up
 */
export async function removeProgram({
  presence,
  ...options
}: ProgramEntryOptions & { presence: Pick<PresenceClient, "requestStop" | "waitUntilRunning"> }) {
  await stopRunning(presence);
  remove(options);
  unregisterProgram(options);
}
