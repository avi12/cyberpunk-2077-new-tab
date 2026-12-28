import { existsSync } from "node:fs";
import path from "node:path";

import { createDebounce } from "./debounce.ts";
import { watchDirectory } from "./directory-watch.ts";
import {
  isProfileDirectory,
  JOURNEYS_DATABASE_FILE_NAME,
  LOCAL_STATE_FILE_NAME,
  userDataDirectory
} from "./edge-paths.ts";
import { appDataDirectory } from "./identity.ts";
import { writeLog } from "./log.ts";

const SETTLE_MILLISECONDS = 400;

const RENAME_EVENT = "rename";

const CHANGE_EVENT = "change";

function isNamed(expected: string) {
  return (name: string) => path.basename(name).toLowerCase() === expected.toLowerCase();
}

/**
 * Calls `onChanged` after a 400 ms quiet spell once a profile appeared, vanished, was renamed or
 * gained or lost a journeys database; undefined where there is no Edge folder to watch
 */
export function watchProfiles({
  onChanged,
  userData = userDataDirectory(),
  appDataDirectory: directory = appDataDirectory(),
  settleMilliseconds = SETTLE_MILLISECONDS
}: {
  onChanged: () => void;
  userData?: string;
  appDataDirectory?: string;
  settleMilliseconds?: number;
}) {
  if (!existsSync(userData)) {
    return undefined;
  }

  const settle = createDebounce({
    milliseconds: settleMilliseconds,
    action: onChanged
  });

  function onProblem(message: string) {
    writeLog({
      message: `profiles: ${message}`,
      directory
    });
  }

  function restartOn(expected: string) {
    return (eventType: string) => {
      const isExpected = eventType === expected;
      if (isExpected) {
        settle.restart();
      }
    };
  }

  const watchers = [
    watchDirectory({
      directory: userData,
      isMatch: isNamed(JOURNEYS_DATABASE_FILE_NAME),
      onEvent: restartOn(RENAME_EVENT),
      onProblem,
      isRecursive: true
    }),
    watchDirectory({
      directory: userData,
      isMatch: isProfileDirectory,
      onEvent: restartOn(RENAME_EVENT),
      onProblem
    }),
    watchDirectory({
      directory: userData,
      isMatch: isNamed(LOCAL_STATE_FILE_NAME),
      onEvent: restartOn(CHANGE_EVENT),
      onProblem
    })
  ];
  const started = watchers.filter(watcher => watcher !== undefined);
  if (!started.length) {
    return undefined;
  }

  return {
    close() {
      settle.cancel();
      for (const watcher of started) {
        watcher.close();
      }
    }
  };
}
