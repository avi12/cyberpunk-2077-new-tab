import { watch } from "node:fs";

import { describeError } from "./errors.ts";

/**
 * One watcher over `directory`; `onEvent` hears every event whose file name `isMatch` accepts (a
 * name Windows does not report always matches). Returns undefined, after telling `onProblem`, when
 * the directory cannot be watched.
 */
export function watchDirectory({
  directory,
  isMatch,
  onEvent,
  onProblem,
  isRecursive = false
}: {
  directory: string;
  isMatch: (name: string) => boolean;
  onEvent: (eventType: string, name: string) => void;
  onProblem: (message: string) => void;
  isRecursive?: boolean;
}) {
  try {
    const watcher = watch(directory, { recursive: isRecursive }, (eventType, name) => {
      const fileName = name ?? "";
      const isWanted = !fileName || isMatch(fileName);
      if (isWanted) {
        onEvent(eventType, fileName);
      }
    });
    watcher.on("error", error => onProblem(`${directory} stopped - ${error.message}`));

    return watcher;
  } catch (error) {
    onProblem(`${directory} could not be watched - ${describeError(error)}`);

    return undefined;
  }
}
