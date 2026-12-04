import type { DisplayPreferences } from "@/lib/storage/schema";

import { IS_EDGE } from "@/features/companion/setup/platform";

/** A stored `true` can sync into a non-Edge browser, where the section can never show. */
export function isCopilotShowing(preferences: DisplayPreferences) {
  return IS_EDGE && preferences.showCopilot;
}
