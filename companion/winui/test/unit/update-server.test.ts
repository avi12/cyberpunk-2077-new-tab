import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import type { Server } from "node:http";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";

import { createUpdateServer } from "#infra/gcp/server/static-server.ts";

const TOKEN = "0123456789abcdef0123456789abcdef";
const FEED_PATH = `/${TOKEN}/journeys`;
const ZIP_BYTES = Buffer.from("0123456789");
const STATUS_OK = 200;
const STATUS_PARTIAL = 206;
const STATUS_NOT_FOUND = 404;
const STATUS_NOT_ALLOWED = 405;
const STATUS_NOT_SATISFIABLE = 416;

let directory = "";
let server: Server;
let port = 0;

function fetchRaw({
  path,
  method = "GET",
  headers = {}
}: {
  path: string;
  method?: string;
  headers?: Record<string, string>;
}) {
  return new Promise<{
    status: number;
    headers: Record<string, string | string[] | undefined>;
    body: Buffer;
  }>((resolve, reject) => {
    const outgoing = request(
      {
        host: "127.0.0.1",
        port,
        path,
        method,
        headers
      },
      incoming => {
        const chunks: Buffer[] = [];
        incoming.on("data", chunk => chunks.push(chunk));
        incoming.on("end", () =>
          resolve({
            status: incoming.statusCode ?? 0,
            headers: incoming.headers,
            body: Buffer.concat(chunks)
          })
        );
      }
    );
    outgoing.on("error", reject);
    outgoing.end();
  });
}

before(async () => {
  directory = mkdtempSync(join(tmpdir(), "update-server-"));
  mkdirSync(join(directory, TOKEN, "journeys"), { recursive: true });
  writeFileSync(join(directory, TOKEN, "journeys", "cyber-journeys-1.0.0.zip"), ZIP_BYTES);
  writeFileSync(join(directory, TOKEN, "journeys", "releases.json"), '{"releases":[]}');
  writeFileSync(join(directory, "secret.txt"), "secret");
  server = createUpdateServer({
    rootDirectory: directory,
    token: TOKEN,
    app: "journeys",
    releaseName: "cyber-journeys"
  });
  await new Promise<void>(resolve => {
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  assert.ok(address !== null && typeof address === "object");
  port = address.port;
});

after(() => {
  server.close();
  rmSync(directory, {
    recursive: true,
    force: true
  });
});

describe("update feed server", () => {
  test("answers /health", async () => {
    const response = await fetchRaw({ path: "/health" });
    assert.equal(response.status, STATUS_OK);
  });

  test("serves a zip with its type, length and a year of caching", async () => {
    const response = await fetchRaw({ path: `${FEED_PATH}/cyber-journeys-1.0.0.zip` });
    assert.equal(response.status, STATUS_OK);
    assert.equal(response.headers["content-type"], "application/zip");
    assert.equal(response.headers["content-length"], String(ZIP_BYTES.length));
    assert.equal(response.headers["cache-control"], "public, max-age=31536000, immutable");
    assert.deepEqual(response.body, ZIP_BYTES);
  });

  test("never caches releases.json", async () => {
    const response = await fetchRaw({ path: `${FEED_PATH}/releases.json` });
    assert.equal(response.status, STATUS_OK);
    assert.equal(response.headers["cache-control"], "no-cache");
    assert.match(String(response.headers["content-type"]), /^application\/json/u);
  });

  test("serves a byte range with 206", async () => {
    const response = await fetchRaw({
      path: `${FEED_PATH}/cyber-journeys-1.0.0.zip`,
      headers: {
        range: "bytes=2-5"
      }
    });
    assert.equal(response.status, STATUS_PARTIAL);
    assert.equal(response.headers["content-range"], `bytes 2-5/${ZIP_BYTES.length}`);
    assert.equal(response.body.toString(), "2345");
  });

  test("serves an open-ended range", async () => {
    const response = await fetchRaw({
      path: `${FEED_PATH}/cyber-journeys-1.0.0.zip`,
      headers: {
        range: "bytes=7-"
      }
    });
    assert.equal(response.status, STATUS_PARTIAL);
    assert.equal(response.body.toString(), "789");
  });

  test("refuses a bad range with 416", async () => {
    for (const range of ["bytes=50-60", "bytes=5-2", "bytes=abc", "bytes=-"]) {
      const response = await fetchRaw({
        path: `${FEED_PATH}/cyber-journeys-1.0.0.zip`,
        headers: {
          range
        }
      });
      assert.equal(response.status, STATUS_NOT_SATISFIABLE, range);
      assert.equal(response.headers["content-range"], `bytes */${ZIP_BYTES.length}`);
    }
  });

  test("answers 404 outside the token path, for a directory and for a wrong token", async () => {
    for (const path of [
      "/",
      "/secret.txt",
      `/${TOKEN}/`,
      `${FEED_PATH}/`,
      FEED_PATH,
      `/${"f".repeat(32)}/journeys/releases.json`
    ]) {
      const response = await fetchRaw({ path });
      assert.equal(response.status, STATUS_NOT_FOUND, path);
    }
  });

  test("answers 404 to an encoded traversal", async () => {
    const response = await fetchRaw({ path: `${FEED_PATH}/%2e%2e/%2e%2e/secret.txt` });
    assert.equal(response.status, STATUS_NOT_FOUND);
  });

  test("survives a malformed escape", async () => {
    const response = await fetchRaw({ path: "/%zz" });
    assert.equal(response.status, STATUS_NOT_FOUND);
    const after = await fetchRaw({ path: "/health" });
    assert.equal(after.status, STATUS_OK);
  });

  test("answers 405 to anything but GET and HEAD", async () => {
    const response = await fetchRaw({
      path: `${FEED_PATH}/releases.json`,
      method: "POST"
    });
    assert.equal(response.status, STATUS_NOT_ALLOWED);
  });
});
