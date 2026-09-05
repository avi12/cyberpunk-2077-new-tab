/**
 * The native messaging endpoint Edge spawns. It reads one request from stdin, answers it, and exits.
 *
 * The framing it reads and writes is `native-message.mjs`; what is true only here is that nothing
 * other than an answer may ever reach stdout.
 *
 * It answers with what it reads only while the resident app is running. That is the whole switch:
 * quitting the app is not hiding an icon, it is Edge asking and being told no.
 */

import { readJourneys } from "./journeys.mjs";
import { log } from "./log.mjs";
import { encodeMessage, NOT_RUNNING_ANSWER, readFirstMessage, REQUEST_KIND } from "./native-message.mjs";
import { isRunning } from "./presence.mjs";
import { readTips } from "./tips.mjs";
import { VERSION } from "./version.mjs";
import process from "node:process";

/**
 * What may be asked for, and what each answer is filed under.
 *
 * A request naming nothing is asking for journeys, because for a while that was all there was to
 * ask for - an extension older than this app must keep working against it.
 *
 * Every answer already carries the version, so asking for the version is asking for nothing else:
 * it is how `status` finds out which build of the app Edge would actually spawn.
 */
const READERS = {
  [REQUEST_KIND.journeys]: readJourneys,
  [REQUEST_KIND.tips]: readTips,
  [REQUEST_KIND.version]: () => ({ ok: true })
};

const DEFAULT_KIND = REQUEST_KIND.journeys;

function send(payload) {
  process.stdout.write(
    encodeMessage({
      version: VERSION,
      ...payload
    })
  );
}

async function answerFor({ kind, profile }) {
  // Own properties only: the request is a stranger's JSON, and `constructor` is not a reader.
  if (!Object.hasOwn(READERS, kind)) {
    return {
      ok: false,
      error: `unknown request "${kind}" - expected one of: ${Object.keys(READERS).join(", ")}`
    };
  }

  // The version is answered whether or not the app is running: `status` asks for it to report which
  // build Edge would spawn, and that is worth knowing about an app that is switched off too.
  if (kind !== REQUEST_KIND.version && !(await isRunning())) {
    return NOT_RUNNING_ANSWER;
  }

  try {
    return READERS[kind](profile);
  } catch (error) {
    return {
      ok: false,
      error: String(error?.message ?? error)
    };
  }
}

const request = await readFirstMessage(process.stdin);
const kind = typeof request?.kind === "string" ? request.kind : DEFAULT_KIND;
const answer = await answerFor({
  kind,
  profile: typeof request?.profile === "string" ? request.profile : ""
});

// Logged before the answer goes out, not after: whoever asked is free to kill this process the
// instant it has read the answer, and a line written after that is a line that never happens.
log(`host: ${kind} - ${answer.ok ? "ok" : answer.error}`);
send(answer);
process.exit(0);
