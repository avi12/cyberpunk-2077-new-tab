/** The words the app answers to, in the order an unknown word lists them */
export const COMMAND = {
  host: "host",
  install: "install",
  uninstall: "uninstall",
  status: "status",
  start: "start",
  stop: "stop",
  tray: "tray",
  run: "run",
  read: "read",
  readTips: "read-tips",
  profiles: "profiles"
} as const;
export type Command = (typeof COMMAND)[keyof typeof COMMAND];

const COMMAND_NAMES: readonly string[] = Object.values(COMMAND);

export function isCommand(word: string): word is Command {
  return COMMAND_NAMES.includes(word);
}

export function expectedCommands() {
  return COMMAND_NAMES.join(", ");
}

/**
 * Edge names the calling extension's origin, which means "be a host";
 * everything else says the word outright, and nothing at all is the tray
 */
export function commandFrom({ args, isOrigin }: {
  args: readonly string[];
  isOrigin(argument: string): boolean;
}) {
  const [first] = args;
  const isMissing = first === undefined;
  if (isMissing) {
    return COMMAND.tray;
  }

  return isOrigin(first) ? COMMAND.host : first;
}
