/**
 * The native messaging endpoint Edge spawns. It reads one request from stdin, answers it, and exits.
 *
 * The framing it reads and writes is `native-message.mjs`; what is true only here is that nothing
 * other than an answer may ever reach stdout.
 */

import { readJourneys } from "./journeys.mjs";
import { encodeMessage, readFirstMessage, REQUEST_KIND } from "./native-message.mjs";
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

const request = await readFirstMessage(process.stdin);
const kind = typeof request?.kind === "string" ? request.kind : DEFAULT_KIND;
try {
  // Own properties only: the request is a stranger's JSON, and `constructor` is not a reader.
  if (!Object.hasOwn(READERS, kind)) {
    throw new Error(`unknown request "${kind}" - expected one of: ${Object.keys(READERS).join(", ")}`);
  }

  send(READERS[kind](typeof request?.profile === "string" ? request.profile : ""));
} catch (error) {
  send({
    ok: false,
    error: String(error?.message ?? error)
  });
}
process.exit(0);
