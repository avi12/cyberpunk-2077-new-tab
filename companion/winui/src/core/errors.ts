import { z } from "zod";

import { createGuard } from "./shared.ts";

/** A failure that says the process exists but belongs to someone this one may not signal */
const isPermissionDenied = createGuard(z.object({ code: z.literal("EPERM") }));

const DIGITS_ONLY = /^[0-9]+$/;

/** The process id a pipe or a file gave as text, or undefined for anything else, such as a file not written yet */
export function processIdFrom(text: string) {
  return DIGITS_ONLY.test(text) ? Number(text) : undefined;
}

export function isProcessAlive(processId: number) {
  try {
    process.kill(processId, 0);

    return true;
  } catch (error) {
    return isPermissionDenied(error);
  }
}

/** The one line a log or a report shows for anything thrown: an error's message, else the value as text */
export function describeError(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}
