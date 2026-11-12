import type { Readable } from "node:stream";

const LENGTH_PREFIX_BYTES = 4;

/** A length no real message reaches; a stray byte on the wire cannot ask for a gigabyte */
const BYTES_PER_KIBIBYTE = 1024;

const MAXIMUM_MESSAGE_MEBIBYTES = 64;

export const MAXIMUM_MESSAGE_BYTES = MAXIMUM_MESSAGE_MEBIBYTES * BYTES_PER_KIBIBYTE * BYTES_PER_KIBIBYTE;

/** The names that may be asked for; the extension asks by these spellings */
export const RequestKind = {
  journeys: "journeys",
  tips: "tips",
  version: "version",
  watch: "watch"
} as const;

export type RequestKind = typeof RequestKind[keyof typeof RequestKind];

const REQUEST_KINDS: readonly string[] = Object.values(RequestKind);

export function isKnownRequestKind(kind: string) {
  return REQUEST_KINDS.includes(kind);
}

export function requestKindNames() {
  return REQUEST_KINDS.join(", ");
}

/** A 4-byte little-endian length, then the UTF-8 bytes */
export function frame(json: string) {
  const body = Buffer.from(json, "utf8");
  const header = Buffer.alloc(LENGTH_PREFIX_BYTES);
  header.writeUInt32LE(body.length);

  return Buffer.concat([header, body]);
}

function readExactly({ stream, byteCount }: {
  stream: Readable;
  byteCount: number;
}) {
  return new Promise<Buffer | undefined>(resolve => {
    function finish(result: Buffer | undefined) {
      stream.off("readable", attempt);
      stream.off("end", ended);
      stream.off("close", ended);
      stream.off("error", ended);
      resolve(result);
    }

    function attempt() {
      const chunk: unknown = stream.read(byteCount);
      if (!Buffer.isBuffer(chunk)) {
        return;
      }

      finish(chunk.length === byteCount ? chunk : undefined);
    }

    function ended() {
      attempt();
      finish(undefined);
    }

    stream.on("readable", attempt);
    stream.once("end", ended);
    stream.once("close", ended);
    stream.once("error", ended);
    attempt();
    const isGone = stream.readableEnded || stream.destroyed;
    if (isGone) {
      finish(undefined);
    }
  });
}

/** Exactly one message, or undefined when the stream ends or its length is negative or over the limit */
// eslint-disable-next-line no-restricted-syntax -- the signature is fixed by docs/parity-plan.md
export async function readFirstMessage(stream: Readable, limit = MAXIMUM_MESSAGE_BYTES) {
  const header = await readExactly({
    stream,
    byteCount: LENGTH_PREFIX_BYTES
  });
  const isHeaderIsMissing = header === undefined;
  if (isHeaderIsMissing) {
    return undefined;
  }

  const length = header.readInt32LE();
  const isUnreadable = length < 0 || length > limit;
  if (isUnreadable) {
    return undefined;
  }

  const isLengthIs0 = length === 0;
  if (isLengthIs0) {
    return "";
  }

  const body = await readExactly({
    stream,
    byteCount: length
  });

  return body?.toString("utf8");
}
