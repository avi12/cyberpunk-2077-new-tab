import { watch } from "node:fs";
import type { FSWatcher } from "node:fs";

import { describeError } from "./errors.ts";

export interface DirectoryWatch {
  close(): void;
}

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
  let watcher: FSWatcher;
  try {
    watcher = watch(directory, { recursive: isRecursive }, (eventType, name) => {
      const fileName = name ?? "";
      const isWanted = fileName.length === 0 || isMatch(fileName);
      if (isWanted) {
        onEvent(eventType, fileName);
      }
    });
  } catch (error) {
    const message = describeError(error);
    onProblem(`${directory} could not be watched - ${message}`);

    return undefined;
  }

  watcher.on("error", error => {
    onProblem(`${directory} stopped - ${error.message}`);
  });

  return { close: () => watcher.close() };
}
