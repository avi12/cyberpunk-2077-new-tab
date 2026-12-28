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

  test("an empty stream is undefined", async () => {
    assert.equal(await readFirstMessage({ stream: streamOf() }), undefined);
  });

  test("a stream that ends inside the header is undefined", async () => {
    assert.equal(await readFirstMessage({ stream: streamOf(Buffer.from([5, 0])) }), undefined);
  });

  test("a stream that ends inside the body is undefined", async () => {
    assert.equal(await readFirstMessage({ stream: streamOf(lengthHeader(10), Buffer.from("abc")) }), undefined);
  });

  test("a zero length is an empty message", async () => {
    assert.equal(await readFirstMessage({ stream: streamOf(lengthHeader(0)) }), "");
  });

  test("a negative length is undefined", async () => {
    assert.equal(await readFirstMessage({ stream: streamOf(lengthHeader(-1), Buffer.from("x")) }), undefined);
  });

  test("a length over the 64 MiB limit is undefined and its body is never waited for", async () => {
    assert.equal(MAXIMUM_MESSAGE_BYTES, 64 * 1024 * 1024);
    const stream = new PassThrough();
    stream.write(lengthHeader(MAXIMUM_MESSAGE_BYTES + 1));

    assert.equal(await readFirstMessage({ stream }), undefined);
  });

  test("a length exactly at the limit is accepted as a length", async () => {
    const stream = new PassThrough();
    stream.write(lengthHeader(8));
    stream.write(Buffer.from("12345678"));

    assert.equal(
      await readFirstMessage({
        stream,
        limit: 8
      }),
      "12345678"
    );
  });

  test("a custom limit refuses a longer message", async () => {
    assert.equal(
      await readFirstMessage({
        stream: streamOf(frame("123456789")),
        limit: 8
      }),
      undefined
    );
  });

  test("multi-byte UTF-8 split across chunks decodes whole", async () => {
    const bytes = frame("שלום");

    assert.equal(await readFirstMessage({ stream: streamOf(bytes.subarray(0, 5), bytes.subarray(5)) }), "שלום");
  });
});
