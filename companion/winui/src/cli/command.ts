import { z } from "zod";

import { createGuard } from "#src/core/zod-guard.ts";

/** The words the app answers to, in the order an unknown word lists them */
export const COMMAND = {
  HOST: "host",
  INSTALL: "install",
  UNINSTALL: "uninstall",
  STATUS: "status",
  START: "start",
  STOP: "stop",
  TRAY: "tray",
  RUN: "run",
  READ: "read",
  READ_TIPS: "read-tips",
  PROFILES: "profiles"
} as const;
export type Command = (typeof COMMAND)[keyof typeof COMMAND];

const COMMAND_NAMES: readonly string[] = Object.values(COMMAND);

export const isCommand = createGuard(z.enum(COMMAND));

export function expectedCommands() {
  return COMMAND_NAMES.join(", ");
}

/**
 * Edge names the calling extension's origin, which means "be a host";
 * everything else says the word outright, and nothing at all is the tray
 */
export function commandFrom({ args, isOrigin }: { args: readonly string[]; isOrigin(argument: string): boolean }) {
  const [first] = args;
  const isMissing = first === undefined;
  if (isMissing) {
    return COMMAND.TRAY;
  }

  return isOrigin(first) ? COMMAND.HOST : first;
}
