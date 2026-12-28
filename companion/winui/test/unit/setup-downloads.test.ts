import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";

import { CONTENT, createFeed, FEED } from "./feed-fixtures.ts";

const INSTALLER = `${FEED}/cyber-journeys-0.10.0.exe`;
const STATUS = {
  OK: 200,
  FOUND: 302,
  NOT_FOUND: 404,
  UNAVAILABLE: 503
} as const;
// The server counts when its response finishes, which can land just after the client has the body
const SETTLE_MS = 25;

describe("setup exe downloads", async () => {
  const feed = createFeed({
    "cyber-journeys-0.10.0.exe": CONTENT,
    "cyber-journeys-setup.exe": CONTENT,
    "cyber-journeys-1.0.0.zip": CONTENT,
    "releases.json": JSON.stringify({
      releases: [{ version: "0.9.0" }, { version: "0.10.0" }, { version: "0.2.0" }]
    })
  });
  let count = 0;
  const origin = await feed.serve({
    counter: {
      increment() {
        count++;
        return Promise.resolve();
      },
      read: () => Promise.resolve(count)
    }
  });
  const failingOrigin = await feed.serve({
    counter: {
      increment: () => Promise.reject(new Error("bucket down")),
      read: () => Promise.reject(new Error("bucket down"))
    }
  });

  async function countAfter(response: Response | Promise<Response>) {
    const countBefore = count;
    await (await response).arrayBuffer();
    await delay(SETTLE_MS);
    return count - countBefore;
  }

  function countInstaller(init: RequestInit) {
    return countAfter(fetch(`${origin}${INSTALLER}`, init));
  }

  test("latest redirects to the newest pinned setup, uncached and uncounted", async () => {
    const response = await fetch(`${origin}${FEED}/latest`, { redirect: "manual" });
    assert.equal(response.status, STATUS.FOUND);
    assert.equal(response.headers.get("location"), INSTALLER);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(await countAfter(response), 0);
  });

  test("following latest counts the download once", async () => {
    assert.equal(await countAfter(fetch(`${origin}${FEED}/latest`)), 1);
  });

  test("a setup exe is an uncached attachment and counted once", async () => {
    const response = await fetch(`${origin}${INSTALLER}`);
    assert.equal(response.status, STATUS.OK);
    assert.equal(response.headers.get("content-type"), "application/vnd.microsoft.portable-executable");
    assert.equal(response.headers.get("content-disposition"), 'attachment; filename="cyber-journeys-0.10.0.exe"');
    assert.equal(response.headers.get("cache-control"), "no-cache");
    await delay(SETTLE_MS);
    assert.equal(await countAfter(fetch(`${origin}${FEED}/cyber-journeys-setup.exe`)), 1);
  });

  test("a range from the first byte counts, a resumed range does not", async () => {
    for (const [range, counted] of Object.entries({
      "bytes=0-": 1,
      "bytes=4-": 0,
      "bytes=-4": 0
    })) {
      assert.equal(
        await countInstaller({
          headers: {
            Range: range
          }
        }),
        counted,
        range
      );
    }
  });

  test("HEAD and a bot are not counted", async () => {
    assert.equal(await countInstaller({ method: "HEAD" }), 0);
    assert.equal(
      await countInstaller({
        headers: {
          "User-Agent": "Mozilla/5.0 (compatible; Googlebot/2.1)"
        }
      }),
      0
    );
  });

  test("the zip and the feed are not counted", async () => {
    for (const file of ["cyber-journeys-1.0.0.zip", "releases.json"]) {
      const response = await fetch(`${origin}${FEED}/${file}`);
      assert.equal(response.status, STATUS.OK);
      assert.equal(response.headers.get("content-disposition"), null);
      assert.equal(await countAfter(response), 0);
    }
  });

  test("a failing counter never breaks the download", async () => {
    const response = await fetch(`${failingOrigin}${INSTALLER}`);
    assert.equal(response.status, STATUS.OK);
    assert.equal(await response.text(), CONTENT);
    await delay(SETTLE_MS);
    assert.equal((await fetch(`${failingOrigin}/health`)).status, STATUS.OK);
    assert.equal((await fetch(`${failingOrigin}${FEED}/downloads`)).status, STATUS.UNAVAILABLE);
  });

  test("downloads answers the count as JSON for avi12.com", async () => {
    const response = await fetch(`${origin}${FEED}/downloads`);
    assert.equal(response.status, STATUS.OK);
    assert.equal(response.headers.get("cache-control"), "public, max-age=60");
    assert.equal(response.headers.get("access-control-allow-origin"), "https://avi12.com");
    assert.deepEqual(await response.json(), { count });
  });

  test("latest answers 404 when the newest version has no setup exe", async () => {
    writeFileSync(join(feed.feedDirectory, "releases.json"), JSON.stringify({ releases: [{ version: "2.0.0" }] }));
    const response = await fetch(`${origin}${FEED}/latest`, { redirect: "manual" });
    assert.equal(response.status, STATUS.NOT_FOUND);
  });
});
