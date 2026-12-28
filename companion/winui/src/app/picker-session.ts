import type { ProfilesPort } from "#src/tray/ports.ts";

import type { PickerGuard } from "./picker-guard.ts";

export interface PickerWindowHandle {
  focus(): void;
  readonly closed: Promise<number>;
}

/** The picker is reachable only where there is something to choose between: two or more profiles */
export function isPickerOffered(profiles: ProfilesPort) {
  return profiles.isChoosable(profiles.list());
}

/**
 * The `profiles` command: no window when there is nothing to choose, otherwise
 * one picker per session; it ends when its window closes
 */
export async function runPicker({
  profiles,
  guard,
  openWindow
}: {
  profiles: ProfilesPort;
  guard: Pick<PickerGuard, "claim" | "askFocus" | "release">;
  openWindow(): PickerWindowHandle;
}) {
  if (!isPickerOffered(profiles)) {
    return 0;
  }

  let picker: PickerWindowHandle | undefined = undefined;
  const isOnlyPicker = await guard.claim(() => picker?.focus());
  if (!isOnlyPicker) {
    await guard.askFocus();
    return 0;
  }

  picker = openWindow();
  const code = await picker.closed;
  guard.release();
  return code;
}
