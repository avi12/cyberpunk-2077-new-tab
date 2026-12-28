import { z } from "zod";

import type { ProfileLocation } from "./edge-paths.ts";
import { describeError } from "./errors.ts";
import { IDENTITY } from "./identity.ts";
import { readJourneys } from "./journeys.ts";
import { writeLog } from "./log.ts";
import { frame, isKnownRequestKind, readFirstMessage } from "./native-message.ts";
import { Answer } from "./payload.ts";
import type { PresenceClient } from "./presence.ts";
import { CompanionRequestField, CompanionRequestKind } from "./shared.ts";
import { readTips } from "./tips.ts";
import { runWatch, watchReady } from "./watch.ts";
import type { WatchOptions } from "./watch.ts";

/** A request naming nothing asks for journeys, which is all there once was to ask for */
const requestSchema = z.object({
  [CompanionRequestField.KIND]: z.string().catch(CompanionRequestKind.JOURNEYS),
  [CompanionRequestField.PROFILE]: z.string().catch("")
});

/** The request is a stranger's JSON, so anything unreadable in it asks for the default */
function parseRequest(text = "") {
  try {
    return requestSchema.parse(JSON.parse(text));
  } catch {
    return requestSchema.parse({});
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
    const expected = Object.values(CompanionRequestKind).join(", ");

    return Answer.refusal(`unknown request "${kind}" - expected one of: ${expected}`);
  }

  // The version is answered whether or not the app is running: `status` asks for it
  const isVersionRequest = kind === CompanionRequestKind.VERSION;
  if (isVersionRequest) {
    return Answer.success();
  }

  if (!(await presence.isRunning())) {
    return Answer.notRunning();
  }

  const request = {
    profile,
    location
  };
  const isWatchRequest = kind === CompanionRequestKind.WATCH;
  if (isWatchRequest) {
    return watchReady(request);
  }

  try {
    return kind === CompanionRequestKind.JOURNEYS ? readJourneys(request) : readTips(request);
  } catch (error) {
    return Answer.refusal(describeError(error));
  }
}

/**
 * The native messaging host: one framed request, one framed answer, and then the exit code; a watch
 * is answered and then held. Nothing but a framed answer is ever written to `stdout`
 */
export async function runHost({
  stdin,
  stdout,
  presence,
  location = {},
  settleMilliseconds,
  version = IDENTITY.version,
  isStoreBuild = IDENTITY.isStoreBuild,
  log = message =>
    writeLog({
      message,
      directory: location.appDataDirectory
    })
}: Pick<WatchOptions, "stdin" | "stdout" | "presence"> &
  Partial<Pick<WatchOptions, "location" | "settleMilliseconds" | "version" | "isStoreBuild" | "log">>) {
  stdout.on("error", () => {});

  const { kind, profile } = parseRequest(await readFirstMessage({ stream: stdin }));
  const answer = await answerFor({
    kind,
    profile,
    presence,
    location
  });

  // Logged before the answer goes out: whoever asked may kill this process the instant it has read it
  log(`host: ${kind} - ${answer.isOk ? "ok" : answer.error}`);
  const bytes = frame(
    answer.toJson({
      version,
      isStoreBuild
    })
  );
  await new Promise<void>(resolve => {
    stdout.write(bytes, () => resolve());
  });

  const isWatchStarting = kind === CompanionRequestKind.WATCH && (answer.isOk || answer.isAppStopped);
  if (!isWatchStarting) {
    return 0;
  }

  return await runWatch({
    profile,
    stdin,
    stdout,
    presence,
    startWith: answer.isOk ? "hold" : "await",
    location,
    settleMilliseconds,
    version,
    isStoreBuild,
    log
  });
}
