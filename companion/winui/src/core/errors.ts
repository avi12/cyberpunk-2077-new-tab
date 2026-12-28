import { z } from "zod";

import { createGuard } from "./zod-guard.ts";

/** A failure that says the process exists but belongs to someone this one may not signal */
export const isPermissionDenied = createGuard(z.object({ code: z.literal("EPERM") }));

/** The one line a log or a report shows for anything thrown: an error's message, else the value as text */
export function describeError(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}
