import type { FSWatcher } from "node:fs";
import path from "node:path";
import type { Readable, Writable } from "node:stream";

import { createDebounce } from "./debounce.ts";
import { watchDirectory } from "./directory-watch.ts";
import {
  COPILOT_TIPS_FILE_NAME,
  JOURNEYS_DATABASE_FILE_NAME,
  resolveJourneysProfile,
  resolveTipsProfile
} from "./edge-paths.ts";
import type { ProfileLocation, ProfileRequest } from "./edge-paths.ts";
import { appDataDirectory } from "./identity.ts";
import { newestSnapshotTime, NO_SNAPSHOT_TIME } from "./journeys.ts";
import { frame, readFirstMessage } from "./native-message.ts";
import { Answer } from "./payload.ts";
import type { PresenceClient } from "./presence.ts";
import { PROFILE_CHOICE_FILE_NAME } from "./profile-choice.ts";
import { CompanionAnswerField, CompanionRequest } from "./shared.ts";
import { tipsCachedAt } from "./tips.ts";

/** Edge replaces a file rather than editing it, so one write arrives as two or three events */
const SETTLE_MILLISECONDS = 700;

const MICROSECONDS_PER_MILLISECOND = 1000;

interface Source {
  kind: CompanionRequest;
  path: string;
  directories: string[];
  isMatch: (name: string) => boolean;
  fingerprint: () => bigint;
}

export interface WatchOptions {
  profile: string;
  stdin: Readable;
  stdout: Writable;
  presence: PresenceClient;
  /** `hold` when the watch is up; `await` when the app is off and its start is waited for */
  startWith: "hold" | "await";
  location: ProfileLocation;
  settleMilliseconds?: number | undefined;
  version: string;
  isStoreBuild: boolean;
  log: (message: string) => void;
}

/** What a source watches: the resolved file, and the directory of every file that could become it */
function placesOf({ path: resolvedPath, candidatePaths }: { path: string; candidatePaths: string[] }) {
  return {
    path: resolvedPath,
    directories: candidatePaths.map(candidatePath => path.dirname(candidatePath))
  };
}

/**
 * The families that have a file to watch, each with the question that says whether it moved; both
 * resolve the way a read does, so the watch is about whichever profile the extension is answered about
 */
export function watchSources(request: ProfileRequest) {
  const sources: Source[] = [];
  const journeys = resolveJourneysProfile(request);
  if (journeys) {
    sources.push({
      kind: CompanionRequest.JOURNEYS,
      ...placesOf(journeys),
      // The write-ahead log as well as the database: a snapshot can sit in the log for a day
      isMatch: name => name.toLowerCase().startsWith(JOURNEYS_DATABASE_FILE_NAME.toLowerCase()),
      fingerprint: () => newestSnapshotTime(request)
    });
  }

  const tips = resolveTipsProfile(request);
  if (tips) {
    sources.push({
      kind: CompanionRequest.TIPS,
      ...placesOf(tips),
      isMatch: name => name.toLowerCase() === COPILOT_TIPS_FILE_NAME.toLowerCase(),
      fingerprint: () => BigInt(Math.trunc(tipsCachedAt(request) * MICROSECONDS_PER_MILLISECOND))
    });
  }

  return sources;
}

/** Whether there is anything to watch, answered in the shapes a read gives */
export function watchReady(request: ProfileRequest) {
  const hasSources = watchSources(request).length > 0;

  return hasSources
    ? Answer.success().addBoolean({
        name: CompanionAnswerField.WATCHING,
        isTrue: true
      })
    : Answer.nothingToRead("No Edge profile on this machine has anything to watch yet");
}

function keyOf(sources: Source[]) {
  return sources.map(source => [source.kind, source.path, ...source.directories].join("|")).join(",");
}

function kindsOf(sources: Source[]) {
  return sources.map(source => source.kind).join(", ");
}

/**
 * Watches until the extension closes the port; says only that something changed, never what.
 * When the app quits the watch ends and the process waits for the app to come back
 */
export async function runWatch({
  profile,
  stdin,
  stdout,
  presence,
  startWith,
  location,
  settleMilliseconds = SETTLE_MILLISECONDS,
  version,
  isStoreBuild,
  log
}: WatchOptions) {
  function send(answer: Answer) {
    try {
      stdout.write(
        frame(
          answer.toJson({
            version,
            isStoreBuild
          })
        )
      );
    } catch {
      // The port went while this was being written; stdin has ended too, so nothing is left to announce
    }
  }

  const portClosed = new AbortController();
  drainUntilClosed(stdin)
    .then(() => portClosed.abort())
    .catch(() => {});

  const isAppAwaited = startWith === "await" || (await hold()) === "app";
  const isAppStarted = isAppAwaited && (await presence.waitUntilStarted(portClosed.signal));
  if (isAppStarted) {
    log("watch: the app started");
    send(
      Answer.success().addBoolean({
        name: CompanionAnswerField.STARTED,
        isTrue: true
      })
    );
  }

  return 0;

  /** Resolves with what ended the watch: the port or the app */
  async function hold() {
    const request = {
      profile,
      location
    };
    const seen = new Map<string, bigint>();
    const sourceWatchers: FSWatcher[] = [];
    let sources: Source[] = [];
    let isOver = false;
    const { promise: outcome, resolve: finish } = Promise.withResolvers<"port" | "app">();

    function onProblem(message: string) {
      log(`watch: ${message}`);
    }

    const settle = createDebounce({
      milliseconds: settleMilliseconds,
      action() {
        check().catch(() => {});
      }
    });

    function closeSourceWatchers() {
      for (const watcher of sourceWatchers.splice(0)) {
        watcher.close();
      }
    }

    function arm() {
      sources = watchSources(request);
      closeSourceWatchers();
      for (const { directories, isMatch } of sources) {
        const watchers = directories.map(directory =>
          watchDirectory({
            directory,
            isMatch,
            onEvent: () => settle.restart(),
            onProblem
          })
        );
        sourceWatchers.push(...watchers.filter(watcher => watcher !== undefined));
      }
    }

    function endWithApp() {
      if (isOver) {
        return;
      }

      isOver = true;
      log("watch: over - the app stopped");
      send(Answer.notRunning());
      finish("app");
    }

    async function check() {
      if (isOver) {
        return;
      }

      const isMoved = keyOf(watchSources(request)) !== keyOf(sources);
      if (isMoved) {
        arm();
        log(`watch: following the profile - ${kindsOf(sources)}`);
      }

      const isRunning = await presence.isRunning();
      if (isOver) {
        return;
      }

      if (!isRunning) {
        endWithApp();

        return;
      }

      for (const source of sources) {
        const now = source.fingerprint();
        const isChanged = now !== NO_SNAPSHOT_TIME && now !== seen.get(source.kind);
        if (!isChanged) {
          continue;
        }

        seen.set(source.kind, now);
        log(`watch: ${source.kind} changed - ${now}`);
        send(
          Answer.success().addText({
            name: CompanionAnswerField.CHANGED,
            value: source.kind
          })
        );
      }
    }

    arm();
    // Only what was there at the start is old news: a family that appears later is a change
    for (const source of sources) {
      seen.set(source.kind, source.fingerprint());
    }

    // The reader picking a different profile in the tray is a change of everything at once
    const choiceWatcher = watchDirectory({
      directory: location.appDataDirectory ?? appDataDirectory(),
      isMatch: name => name.toLowerCase() === PROFILE_CHOICE_FILE_NAME,
      onEvent: () => settle.restart(),
      onProblem
    });
    log(`watch: holding - ${kindsOf(sources)}`);
    portClosed.signal.addEventListener("abort", () => finish("port"), { once: true });

    // No connection means the app went after the watch was answered, and no later event would say so
    const appWatch = presence.watchApp(endWithApp).then(watch => {
      if (!watch) {
        endWithApp();
      }

      return watch;
    });

    const reason = await outcome;
    isOver = true;
    settle.cancel();
    choiceWatcher?.close();
    closeSourceWatchers();
    (await appWatch)?.close();

    return reason;
  }
}

/** A message on the wire is a message to read, not to act on: the only thing worth knowing is that stdin ended */
async function drainUntilClosed(stdin: Readable) {
  while ((await readFirstMessage({ stream: stdin })) !== undefined) {
    // Reading is the whole of it
  }
}
