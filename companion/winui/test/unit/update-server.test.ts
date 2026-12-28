import assert from "node:assert/strict";
import { once } from "node:events";
import { writeFileSync } from "node:fs";
import { request } from "node:http";
import { join } from "node:path";
import { text } from "node:stream/consumers";
import { describe, test } from "node:test";

import { CONTENT, createFeed, FEED, TOKEN } from "./feed-fixtures.ts";

const ZIP_PATH = `${FEED}/cyber-journeys-1.0.0.zip`;
const STATUS_OK = 200;
const STATUS_PARTIAL = 206;
const STATUS_NOT_FOUND = 404;
const STATUS_NOT_ALLOWED = 405;
const STATUS_NOT_SATISFIABLE = 416;

const feed = createFeed({
  "cyber-journeys-1.0.0.zip": CONTENT,
  "releases.json": '{"releases":[]}'
});
writeFileSync(join(feed.rootDirectory, "secret.txt"), "secret");
const origin = await feed.serve();

/** The path goes out as it is written, where `fetch` would resolve a traversal before sending it */
async function fetchRaw({
  path,
  method = "GET",
  headers = {}
}: {
  path: string;
  method?: string;
  headers?: Record<string, string>;
}) {
  const outgoing = request(origin, {
    path,
    method,
    headers
  });
  outgoing.end();
  const [incoming] = await once(outgoing, "response");
  return {
    status: incoming.statusCode,
    headers: incoming.headers,
    body: await text(incoming)
  };
}

function fetchRange(range: string) {
  return fetchRaw({
    path: ZIP_PATH,
    headers: {
      range
    }
  });
}

describe("update feed server", () => {
  test("answers /health", async () => {
    const response = await fetchRaw({ path: "/health" });
    assert.equal(response.status, STATUS_OK);
  });

  test("serves a zip with its type, length and a year of caching", async () => {
    const response = await fetchRaw({ path: ZIP_PATH });
    assert.equal(response.status, STATUS_OK);
    assert.equal(response.headers["content-type"], "application/zip");
    assert.equal(response.headers["content-length"], String(CONTENT.length));
    assert.equal(response.headers["cache-control"], "public, max-age=31536000, immutable");
    assert.equal(response.body, CONTENT);
  });

  test("never caches releases.json", async () => {
    const response = await fetchRaw({ path: `${FEED}/releases.json` });
    assert.equal(response.status, STATUS_OK);
    assert.equal(response.headers["cache-control"], "no-cache");
    assert.match(String(response.headers["content-type"]), /^application\/json/u);
  });

  test("serves a byte range with 206", async () => {
    const response = await fetchRange("bytes=2-5");
    assert.equal(response.status, STATUS_PARTIAL);
    assert.equal(response.headers["content-range"], `bytes 2-5/${CONTENT.length}`);
    assert.equal(response.body, "2345");
  });

  test("serves an open-ended range", async () => {
    const response = await fetchRange("bytes=7-");
    assert.equal(response.status, STATUS_PARTIAL);
    assert.equal(response.body, "789");
  });

  test("refuses a bad range with 416", async () => {
    for (const range of ["bytes=50-60", "bytes=5-2", "bytes=abc", "bytes=-"]) {
      const response = await fetchRange(range);
      assert.equal(response.status, STATUS_NOT_SATISFIABLE, range);
      assert.equal(response.headers["content-range"], `bytes */${CONTENT.length}`);
    }
  });

  test("answers 404 outside the token path, for a directory, for a wrong token and for an encoded traversal", async () => {
    for (const path of [
      "/",
      "/secret.txt",
      `/${TOKEN}/`,
      `${FEED}/`,
      FEED,
      `/${"f".repeat(32)}/journeys/releases.json`,
      `${FEED}/%2e%2e/%2e%2e/secret.txt`
    ]) {
      const response = await fetchRaw({ path });
      assert.equal(response.status, STATUS_NOT_FOUND, path);
    }
  });

  test("survives a malformed escape", async () => {
    const response = await fetchRaw({ path: "/%zz" });
    assert.equal(response.status, STATUS_NOT_FOUND);
    const after = await fetchRaw({ path: "/health" });
    assert.equal(after.status, STATUS_OK);
  });

  test("answers 405 to anything but GET and HEAD", async () => {
    const response = await fetchRaw({
      path: `${FEED}/releases.json`,
      method: "POST"
    });
    assert.equal(response.status, STATUS_NOT_ALLOWED);
  });
});
