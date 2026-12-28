import { startTray } from "#src/tray/tray.ts";
import type { TrayOptions } from "#src/tray/tray.ts";

/** The resident tray: ends when Quit is chosen or a stop arrives, and at once when another one is already running */
export async function runTray({ options }: { options: Omit<TrayOptions, "quit"> }) {
  const { promise: stopped, resolve } = Promise.withResolvers<void>();
  const tray = await startTray({
    ...options,
    quit: resolve
  });
  if (tray.isRunning) {
    await stopped;
  }

  return 0;
}
