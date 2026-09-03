/**
 * The native messaging endpoint Edge spawns. It reads one request from stdin, answers it, and exits.
 *
 * Protocol (Chromium native messaging): each message is a little-endian uint32 byte length followed
 * by that many bytes of UTF-8 JSON, on stdin and stdout. Nothing else may ever reach stdout.
 */

import { readJourneys } from "./journeys.mjs";
import { readTips } from "./tips.mjs";
import { VERSION } from "./version.mjs";
import process from "node:process";

const LENGTH_PREFIX_BYTES = 4;

/**
 * What the extension may ask for, and what each answer is filed under. The names are the wire
 * contract: `src/lib/companion/native.ts` on the other side asks by the same two, and reads the
 * answer out of the key it named.
 *
 * A request naming nothing is asking for journeys, because for a while that was all there was to
 * ask for - an extension older than this app must keep working against it.
 */
const READERS = {
  journeys: readJourneys,
  tips: readTips
};

const DEFAULT_KIND = "journeys";

function send(payload) {
  const body = Buffer.from(
    JSON.stringify({
      version: VERSION,
      ...payload
    }), "utf8"
  );
  const header = Buffer.alloc(LENGTH_PREFIX_BYTES);
  header.writeUInt32LE(body.length, 0);
  process.stdout.write(header);
  process.stdout.write(body);
}

/** Reads exactly one native message from stdin, then resolves. */
function readOneMessage() {
  return new Promise(resolve => {
    let buffer = Buffer.alloc(0);
    let expectedLength = null;

    function onData(chunk) {
      buffer = Buffer.concat([buffer, chunk]);

      if (expectedLength === null && buffer.length >= LENGTH_PREFIX_BYTES) {
        expectedLength = buffer.readUInt32LE(0);
        buffer = buffer.subarray(LENGTH_PREFIX_BYTES);
      }

      if (expectedLength === null || buffer.length < expectedLength) {
        return;
      }

      process.stdin.off("data", onData);
      try {
        resolve(JSON.parse(buffer.subarray(0, expectedLength).toString("utf8")));
      } catch {
        resolve(null);
      }
    }

    process.stdin.on("data", onData);
    process.stdin.on("end", () => {
      if (expectedLength === null) {
        resolve(null);
      }
    });
  });
}

const request = await readOneMessage();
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
