import { describeError } from "#src/core/errors.ts";

import { commandFrom, expectedCommands, isCommand } from "./command.ts";
import type { Command } from "./command.ts";

export type CommandHandler = (args: readonly string[]) => Promise<number> | number;

export interface DispatchReport {
  finish(title: string): void;
  failure(options: { title: string; message: string }): void;
}

/** Every command is run so that an exception is logged and reported, and the exit code is 1 */
export async function dispatch({
  args,
  handlers,
  report,
  appName,
  log,
  isOrigin
}: {
  args: readonly string[];
  handlers: Record<Command, CommandHandler>;
  report: DispatchReport;
  appName: string;
  log(message: string): void;
  isOrigin(argument: string): boolean;
}) {
  const command = commandFrom({
    args,
    isOrigin
  });
  if (!isCommand(command)) {
    report.failure({
      title: appName,
      message: `unknown command "${command}" - expected one of: ${expectedCommands()}`
    });
    return 1;
  }

  try {
    const code = await handlers[command](args);
    report.finish(appName);
    return code;
  } catch (error) {
    const message = describeError(error);
    log(`${command} failed - ${message}`);
    report.failure({
      title: appName,
      message
    });
    return 1;
  }
}
