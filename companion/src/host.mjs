/**
 * The native messaging endpoint Edge spawns. It reads one request from stdin, answers it, and exits.
 *
 * Protocol (Chromium native messaging): each message is a little-endian uint32 byte length followed
 * by that many bytes of UTF-8 JSON, on stdin and stdout. Nothing else may ever reach stdout.
 */

import { readJourneys } from "./journeys.mjs";
import { VERSION } from "./version.mjs";
import process from "node:process";

const LENGTH_PREFIX_BYTES = 4;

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
try {
  send(readJourneys(typeof request?.profile === "string" ? request.profile : ""));
} catch (error) {
  send({
    ok: false,
    error: String(error?.message ?? error)
  });
}
process.exit(0);
