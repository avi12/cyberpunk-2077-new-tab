import path from "node:path";
import type { Readable, Writable } from "node:stream";

import { createDebounce } from "./debounce.ts";
import { watchDirectory } from "./directory-watch.ts";
import type { DirectoryWatch } from "./directory-watch.ts";
import {
  COPILOT_TIPS_FILE_NAME,
  JOURNEYS_DATABASE_FILE_NAME,
  resolveJourneysProfile,
  resolveTipsProfile
} from "./edge-paths.ts";
import type { ProfileLocation } from "./edge-paths.ts";
import { appDataDirectory, IDENTITY } from "./identity.ts";
import { newestSnapshotTime, NO_SNAPSHOT_TIME } from "./journeys.ts";
import { writeLog } from "./log.ts";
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
  directory: string;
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
  location?: ProfileLocation;
  settleMilliseconds?: number;
  version?: string;
  isStoreBuild?: boolean;
  log?: (message: string) => void;
}

function startsWith({ name, prefix }: { name: string; prefix: string }) {
  return name.toLowerCase().startsWith(prefix.toLowerCase());
}

/**
 * The families that have a file to watch, each with the question that says whether it moved; both
 * resolve the way a read does, so the watch is about whichever profile the extension is answered about
 */
export function watchSources({ profile, location = {} }: { profile: string; location?: ProfileLocation }) {
  const sources: Source[] = [];
  const journeys = resolveJourneysProfile({
    profile,
    location
  });
  const isJourneysIsnotMissing = journeys !== undefined;
  if (isJourneysIsnotMissing) {
    sources.push({
      kind: CompanionRequest.JOURNEYS,
      directory: path.dirname(journeys.path),
      // The write-ahead log as well as the database: a snapshot can sit in the log for a day
      isMatch: name =>
        startsWith({
          name,
          prefix: JOURNEYS_DATABASE_FILE_NAME
        }),
      fingerprint: () =>
        newestSnapshotTime({
          profile,
          location
        })
    });
  }

  const tips = resolveTipsProfile({
    profile,
    location
  });
  const isTipsIsnotMissing = tips !== undefined;
  if (isTipsIsnotMissing) {
    sources.push({
      kind: CompanionRequest.TIPS,
      directory: path.dirname(tips.path),
      isMatch: name => name.toLowerCase() === COPILOT_TIPS_FILE_NAME.toLowerCase(),
      fingerprint: () =>
        BigInt(
          Math.trunc(
            tipsCachedAt({
              profile,
              location
            }) * MICROSECONDS_PER_MILLISECOND
          )
        )
    });
  }

  return sources;
}

/** Whether there is anything to watch, answered in the shapes a read gives */
export function watchReady({ profile, location = {} }: { profile: string; location?: ProfileLocation }) {
  const hasSources =
    watchSources({
      profile,
      location
    }).length > 0;

  return hasSources
    ? Answer.success().addBoolean({
        name: CompanionAnswerField.WATCHING,
        isTrue: true
      })
    : Answer.nothingToRead("No Edge profile on this machine has anything to watch yet");
}

function sourceKey(source: Source) {
  return `${source.kind}|${source.directory}`;
}

/**
 * Watches until the extension closes the port; says only that something changed, never what.
 * When the app quits the watch ends and the process waits for the app to come back
 */
export async function runWatch(options: WatchOptions) {
  const { stdin, stdout, presence, profile, location = {} } = options;
  const directory = location.appDataDirectory ?? appDataDirectory();
  const log =
    options.log ??
    (message =>
      writeLog({
        message,
        directory
      }));
  const answerOptions = {
    version: options.version ?? IDENTITY.version,
    isStoreBuild: options.isStoreBuild ?? IDENTITY.isStoreBuild
  };
  stdout.on("error", () => {});

  function send(answer: Answer) {
    try {
      stdout.write(frame(answer.toJson(answerOptions)));
    } catch {
      // The port went while this was being written; stdin has ended too, so nothing is left to announce
    }
  }

  const portClosed = new AbortController();
  drainUntilClosed(stdin)
    .then(() => portClosed.abort())
    .catch(() => {});

  async function awaitApp() {
    const isStarted = await presence.waitUntilStarted(portClosed.signal);
    if (!isStarted) {
      return 0;
    }

    log("watch: the app started");
    send(
      Answer.success().addBoolean({
        name: CompanionAnswerField.STARTED,
        isTrue: true
      })
    );

    return 0;
  }

  const isOptionsStartWithIsAwait = options.startWith === "await";
  if (isOptionsStartWithIsAwait) {
    return await awaitApp();
  }

  const outcome = await hold();

  return outcome === "app" ? await awaitApp() : 0;

  function hold() {
    const seen = new Map<string, bigint>();
    const sourceWatchers: DirectoryWatch[] = [];
    let sources: Source[] = [];
    let armedKey = "";
    let isOver = false;
    let finish = ignoreResult;
    const outcomePromise = new Promise<"port" | "app">(resolve => {
      finish = resolve;
    });

    function onProblem(message: string) {
      log(`watch: ${message}`);
    }

    const settle = createDebounce({
      milliseconds: options.settleMilliseconds ?? SETTLE_MILLISECONDS,
      action() {
        check().catch(() => {});
      }
    });

    function arm() {
      sources = watchSources({
        profile,
        location
      });
      armedKey = sources.map(sourceKey).join(",");
      for (const watcher of sourceWatchers.splice(0)) {
        watcher.close();
      }

      for (const source of sources) {
        if (!seen.has(source.kind)) {
          seen.set(source.kind, source.fingerprint());
        }

        const watcher = watchDirectory({
          directory: source.directory,
          isMatch: source.isMatch,
          onEvent: () => settle.restart(),
          onProblem
        });
        const isWatcherIsnotMissing = watcher !== undefined;
        if (isWatcherIsnotMissing) {
          sourceWatchers.push(watcher);
        }
      }
    }

    function end(reason: Answer) {
      isOver = true;
      send(reason);
      finish("app");
    }

    async function check() {
      if (isOver) {
        return;
      }

      const isMoved =
        watchSources({
          profile,
          location
        })
          .map(sourceKey)
          .join(",") !== armedKey;
      if (isMoved) {
        arm();
        log(`watch: following the profile - ${sources.map(source => source.kind).join(", ")}`);
      }

      const isRunning = await presence.isRunning();
      if (isOver) {
        return;
      }

      if (!isRunning) {
        end(Answer.notRunning());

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
    // The reader picking a different profile in the tray is a change of everything at once
    const choiceWatcher = watchDirectory({
      directory,
      isMatch: name => name.toLowerCase() === PROFILE_CHOICE_FILE_NAME,
      onEvent: () => settle.restart(),
      onProblem
    });
    log(`watch: holding - ${sources.map(source => source.kind).join(", ")}`);

    function onPortClosed() {
      finish("port");
    }

    portClosed.signal.addEventListener("abort", onPortClosed, { once: true });

    if (portClosed.signal.aborted) {
      onPortClosed();
    }

    // Nothing answering is left to `check` rather than taken as an answer
    const appWatch = presence.watchApp(() => {
      if (isOver) {
        return;
      }

      log("watch: over - the app stopped");
      end(Answer.notRunning());
    });

    return outcomePromise.then(async result => {
      isOver = true;
      settle.cancel();
      portClosed.signal.removeEventListener("abort", onPortClosed);
      choiceWatcher?.close();
      for (const watcher of sourceWatchers) {
        watcher.close();
      }

      (await appWatch)?.close();

      return result;
    });
  }
}

function ignoreResult(_result: "port" | "app") {}

/** A message on the wire is a message to read, not to act on: the only thing worth knowing is that stdin ended */
async function drainUntilClosed(stdin: Readable) {
  while ((await readFirstMessage({ stream: stdin })) !== undefined) {
    // Reading is the whole of it
  }
}
