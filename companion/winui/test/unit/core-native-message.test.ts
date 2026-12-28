import assert from "node:assert/strict";
import { PassThrough } from "node:stream";
import { describe, test } from "node:test";

import { frame, MAXIMUM_MESSAGE_BYTES, readFirstMessage } from "#src/core/native-message.ts";

function streamOf(...chunks: Buffer[]) {
  const stream = new PassThrough();
  for (const chunk of chunks) {
    stream.write(chunk);
  }

  stream.end();

  return stream;
}

function lengthHeader(length: number) {
  const header = Buffer.alloc(4);
  header.writeInt32LE(length);

  return header;
}

describe("framing", () => {
  test("a frame is a 4-byte little-endian length then the UTF-8 bytes", () => {
    assert.deepEqual([...frame("{}")], [2, 0, 0, 0, 0x7b, 0x7d]);
  });

  test("the length counts bytes, not characters", () => {
    const bytes = frame("é\u{1F600}");

    assert.equal(bytes.readUInt32LE(0), 6);
    assert.equal(bytes.subarray(4).toString("utf8"), "é\u{1F600}");
  });

  test("a length above 255 uses the higher bytes", () => {
    const bytes = frame("a".repeat(300));

    assert.deepEqual([...bytes.subarray(0, 4)], [44, 1, 0, 0]);
  });
});

describe("reading one message", () => {
  test("reads the first message and leaves the rest", async () => {
    const stream = streamOf(Buffer.concat([frame("first"), frame("second")]));

    assert.equal(await readFirstMessage({ stream }), "first");
    assert.equal(await readFirstMessage({ stream }), "second");
    assert.equal(await readFirstMessage({ stream }), undefined);
  });

  test("a message that arrives in pieces is read again until whole", async () => {
    const whole = frame('{"kind":"tips"}');
    const stream = new PassThrough();
    const pending = readFirstMessage({ stream });
    for (const byte of whole) {
      stream.write(Buffer.from([byte]));
      await new Promise(resolve => setImmediate(resolve));
    }

    assert.equal(await pending, '{"kind":"tips"}');
  });

  for (const { name, chunks, limit, message } of [
    {
      name: "an empty stream is undefined",
      chunks: []
    },
    {
      name: "a stream that ends inside the header is undefined",
      chunks: [Buffer.from([5, 0])]
    },
    {
      name: "a stream that ends inside the body is undefined",
      chunks: [lengthHeader(10), Buffer.from("abc")]
    },
    {
      name: "a zero length is an empty message",
      chunks: [lengthHeader(0)],
      message: ""
    },
    {
      name: "a negative length is undefined",
      chunks: [lengthHeader(-1), Buffer.from("x")]
    },
    {
      name: "a length exactly at the limit is accepted as a length",
      chunks: [lengthHeader(8), Buffer.from("12345678")],
      limit: 8,
      message: "12345678"
    },
    {
      name: "a custom limit refuses a longer message",
      chunks: [frame("123456789")],
      limit: 8
    },
    {
      name: "multi-byte UTF-8 split across chunks decodes whole",
      chunks: [frame("שלום").subarray(0, 5), frame("שלום").subarray(5)],
      message: "שלום"
    }
  ]) {
    test(name, async () => {
      assert.equal(
        await readFirstMessage({
          stream: streamOf(...chunks),
          ...(limit && {
            limit
          })
        }),
        message
      );
    });
  }

  test("a length over the 64 MiB limit is undefined and its body is never waited for", async () => {
    assert.equal(MAXIMUM_MESSAGE_BYTES, 64 * 1024 * 1024);
    const stream = new PassThrough();
    stream.write(lengthHeader(MAXIMUM_MESSAGE_BYTES + 1));

    assert.equal(await readFirstMessage({ stream }), undefined);
  });
});
