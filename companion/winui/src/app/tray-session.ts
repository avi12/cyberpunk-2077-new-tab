import type { TrayOptions } from "#src/tray/tray.ts";
import { startTray } from "#src/tray/tray.ts";

/** The resident tray: ends when Quit is chosen or a stop arrives, and at once when another one is already running */
export async function runTray({
  options,
  start = startTray
}: {
  options: Omit<TrayOptions, "quit">;
  start?: (options: TrayOptions) => Promise<{ isRunning: boolean }>;
}) {
  const { promise: stopped, resolve } = Promise.withResolvers<void>();
  const tray = await start({
    ...options,
    quit: resolve
  });
  if (!tray.isRunning) {
    return 0;
  }

  await stopped;
  return 0;
}
