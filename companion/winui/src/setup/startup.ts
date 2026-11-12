import { resolveContext } from "./context.ts";
import type { SetupOptions } from "./context.ts";

const RUN_KEY = String.raw`Software\Microsoft\Windows\CurrentVersion\Run`;
const TRAY_ARGUMENT = "tray";

/** Whether Windows owns the login switch, which is so for every packaged build */
export function isStartManagedByWindows(options: SetupOptions = {}) {
  return resolveContext(options).isPackaged;
}

/** Whether the login entry exists */
export function isStartWithWindowsEnabled(options: SetupOptions = {}) {
  const context = resolveContext(options);
  return context.registry.readValue(RUN_KEY, context.identity.displayName) !== undefined;
}

/**
 * Turns the login entry on or off for an unpackaged build and answers with
 * what the registry says afterwards; packaged, nothing is written
 */
// eslint-disable-next-line no-restricted-syntax -- the public signature the plan fixes
export function setStartWithWindows(isEnabled: boolean, options: SetupOptions = {}) {
  const context = resolveContext(options);
  if (context.isPackaged) {
    return isStartWithWindowsEnabled(options);
  }

  const name = context.identity.displayName;
  if (isEnabled) {
    context.registry.setValue(RUN_KEY, name, `"${context.executablePath}" ${TRAY_ARGUMENT}`);
  } else {
    context.registry.deleteValue(RUN_KEY, name);
  }

  return isStartWithWindowsEnabled(options);
}
