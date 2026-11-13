import { existsSync } from "node:fs";
import path from "node:path";

import { createDebounce } from "./debounce.ts";
import { watchDirectory } from "./directory-watch.ts";
import type { DirectoryWatch } from "./directory-watch.ts";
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

function isNamed({ name, expected }: { name: string; expected: string }) {
  return name.toLowerCase() === expected.toLowerCase();
}

/**
 * Calls `onChanged` after a 400 ms quiet spell once a profile appeared, vanished, was renamed or
 * gained or lost a journeys database; undefined where there is no Edge folder to watch
 */
// eslint-disable-next-line no-restricted-syntax -- the signature is fixed by docs/parity-plan.md
export function watchProfiles(
  onChanged: () => void,
  {
    userData = userDataDirectory(),
    appDataDirectory: directory = appDataDirectory(),
    settleMilliseconds = SETTLE_MILLISECONDS
  }: {
    userData?: string;
    appDataDirectory?: string;
    settleMilliseconds?: number;
  } = {}
) {
  if (!existsSync(userData)) {
    return undefined;
  }

  const settle = createDebounce({
    milliseconds: settleMilliseconds,
    action: onChanged
  });

  function onProblem(message: string) {
    writeLog(`profiles: ${message}`, { directory });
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
      isMatch: name =>
        isNamed({
          name: path.basename(name),
          expected: JOURNEYS_DATABASE_FILE_NAME
        }),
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
      isMatch: name =>
        isNamed({
          name,
          expected: LOCAL_STATE_FILE_NAME
        }),
      onEvent: restartOn(CHANGE_EVENT),
      onProblem
    })
  ];
  const started = watchers.filter((watcher): watcher is DirectoryWatch => watcher !== undefined);
  const isStartedLengthIs0 = started.length === 0;
  if (isStartedLengthIs0) {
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
