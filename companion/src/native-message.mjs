/**
 * The wire this app is spoken to over: each message is a little-endian uint32 byte length followed
 * by that many bytes of UTF-8 JSON (Chromium native messaging).
 *
 * Both ends of it live here now - the host Edge spawns, and `status`, which spawns a host of its own
 * to ask what version it is - so the framing and the names that may be asked for sit in one place
 * rather than being spelled out again by whoever is talking.
 */

const LENGTH_PREFIX_BYTES = 4;

/**
 * What may be asked for. The names are the wire contract: `src/lib/companion/native.ts` on the other
 * side asks for `journeys` and `tips` by these spellings and reads the answer out of the key it
 * named, so neither is ever renamed without the extension being renamed with it.
 *
 * `version` is asked for by `status` alone. An app older than the question refuses it, and the
 * refusal carries a version like every other answer does, so even that is an answer.
 */
export const REQUEST_KIND = {
  journeys: "journeys",
  tips: "tips",
  version: "version"
};

/**
 * The answer a host gives while the app is not running, and the second half of the wire contract.
 *
 * `ok: false` on its own already reads as "companion offline" to an extension older than this, so
 * nothing breaks. `isRunning` is the marker a newer one reads to word it correctly: a host that
 * answered at all is proof the app is installed, it is only switched off. Both sides read the shape
 * from here so the marker cannot drift.
 */
export const NOT_RUNNING_ANSWER = {
  ok: false,
  isRunning: false,
  error: "the companion app is not running"
};

export function encodeMessage(payload) {
  const body = Buffer.from(JSON.stringify(payload), "utf8");
  const header = Buffer.alloc(LENGTH_PREFIX_BYTES);
  header.writeUInt32LE(body.length, 0);

  return Buffer.concat([header, body]);
}

/**
 * Reads exactly one message off a stream, or resolves `null` if the stream ends or says something no
 * message can be read out of. Never resolving is the one answer a caller cannot act on, so silence
 * is reported rather than waited out.
 */
export function readFirstMessage(stream) {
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

      stream.off("data", onData);
      try {
        resolve(JSON.parse(buffer.subarray(0, expectedLength).toString("utf8")));
      } catch {
        resolve(null);
      }
    }

    stream.on("data", onData);
    stream.on("end", () => resolve(null));
  });
}
