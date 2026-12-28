import type { Readable, Writable } from "node:stream";

import { z } from "zod";

import type { ProfileLocation } from "./edge-paths.ts";
import { describeError } from "./errors.ts";
import { appDataDirectory, IDENTITY } from "./identity.ts";
import { readJourneys } from "./journeys.ts";
import { writeLog } from "./log.ts";
import { frame, isKnownRequestKind, readFirstMessage, requestKindNames } from "./native-message.ts";
import { Answer } from "./payload.ts";
import type { PresenceClient } from "./presence.ts";
import { CompanionRequestField, CompanionRequestKind } from "./shared.ts";
import { readTips } from "./tips.ts";
import { runWatch, watchReady } from "./watch.ts";
import { isText } from "./zod-guard.ts";

/** A request naming nothing asks for journeys, which is all there once was to ask for */
const DEFAULT_KIND = CompanionRequestKind.JOURNEYS;

const requestSchema = z.record(z.string(), z.unknown());

export interface HostOptions {
  stdin: Readable;
  stdout: Writable;
  presence: PresenceClient;
  location?: ProfileLocation;
  settleMilliseconds?: number;
  version?: string;
  isStoreBuild?: boolean;
  log?: (message: string) => void;
}

/** The request is a stranger's JSON, so anything unreadable in it asks for the default */
function parseRequest(text: string | undefined) {
  const isTextIsMissing = text === undefined;
  if (isTextIsMissing) {
    return {};
  }

  try {
    const parsed = requestSchema.safeParse(JSON.parse(text));

    return parsed.success ? parsed.data : {};
  } catch {
    return {};
  }
}

function textOf(value: unknown) {
  return isText(value) ? value : undefined;
}

function readOrRefuse({ kind, profile, location }: { kind: string; profile: string; location: ProfileLocation }) {
  try {
    return kind === CompanionRequestKind.JOURNEYS
      ? readJourneys({
          profile,
          location
        })
      : readTips({
          profile,
          location
        });
  } catch (error) {
    return Answer.refusal(describeError(error));
  }
}

async function answerFor({
  kind,
  profile,
  presence,
  location
}: {
  kind: string;
  profile: string;
  presence: PresenceClient;
  location: ProfileLocation;
}) {
  if (!isKnownRequestKind(kind)) {
    return Answer.refusal(`unknown request "${kind}" - expected one of: ${requestKindNames()}`);
  }

  // The version is answered whether or not the app is running: `status` asks for it
  const isKindIsRequestKindVersion = kind === CompanionRequestKind.VERSION;
  if (isKindIsRequestKindVersion) {
    return Answer.success();
  }

  if (!(await presence.isRunning())) {
    return Answer.notRunning();
  }

  const isKindIsRequestKindWatch = kind === CompanionRequestKind.WATCH;
  if (isKindIsRequestKindWatch) {
    return watchReady({
      profile,
      location
    });
  }

  return readOrRefuse({
    kind,
    profile,
    location
  });
}

function write({ stdout, bytes }: { stdout: Writable; bytes: Buffer }) {
  return new Promise<void>(resolve => {
    stdout.write(bytes, () => resolve());
  });
}

/**
 * The native messaging host: one framed request, one framed answer, and then the exit code; a watch
 * is answered and then held. Nothing but a framed answer is ever written to `stdout`
 */
export async function runHost(options: HostOptions) {
  const { stdin, stdout, presence, location = {} } = options;
  const directory = location.appDataDirectory ?? appDataDirectory();
  const log =
    options.log ??
    (message =>
      writeLog({
        message,
        directory
      }));
  stdout.on("error", () => {});

  const request = parseRequest(await readFirstMessage({ stream: stdin }));
  const kind = textOf(request[CompanionRequestField.KIND]) ?? DEFAULT_KIND;
  const profile = textOf(request[CompanionRequestField.PROFILE]) ?? "";
  const answer = await answerFor({
    kind,
    profile,
    presence,
    location
  });

  // Logged before the answer goes out: whoever asked may kill this process the instant it has read it
  log(`host: ${kind} - ${answer.isOk ? "ok" : answer.error}`);
  const version = options.version ?? IDENTITY.version;
  const isStoreBuild = options.isStoreBuild ?? IDENTITY.isStoreBuild;
  await write({
    stdout,
    bytes: frame(
      answer.toJson({
        version,
        isStoreBuild
      })
    )
  });

  const isKindIsnotRequestKindWatch = kind !== CompanionRequestKind.WATCH;
  if (isKindIsnotRequestKindWatch) {
    return 0;
  }

  const isWatchable = answer.isOk || answer.isAppStopped;
  if (!isWatchable) {
    return 0;
  }

  return await runWatch({
    profile,
    stdin,
    stdout,
    presence,
    startWith: answer.isOk ? "hold" : "await",
    location,
    version,
    isStoreBuild,
    log,
    ...(options.settleMilliseconds !== undefined && {
      settleMilliseconds: options.settleMilliseconds
    })
  });
}
