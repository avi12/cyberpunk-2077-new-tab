import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import type { Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";

import { createUpdateServer } from "#infra/gcp/server/static-server.ts";

const TOKEN = "0123456789abcdef0123456789abcdef";
const APP = "journeys";
const RELEASE_NAME = "cyber-journeys";
const FEED = `/${TOKEN}/${APP}`;
const INSTALLER = `${FEED}/cyber-journeys-0.10.0.exe`;
const CONTENT = "0123456789";
const BOT_AGENT = "Mozilla/5.0 (compatible; Googlebot/2.1)";
const STATUS = {
  OK: 200,
  FOUND: 302,
  NOT_FOUND: 404,
  UNAVAILABLE: 503
} as const;
// The server counts when its response finishes, which can land just after the client has the body
const SETTLE_MS = 25;

function createFakeCounter() {
  const state = { count: 0 };
  return {
    state,
    increment() {
      state.count++;
      return Promise.resolve();
    },
    read: () => Promise.resolve(state.count)
  };
}

async function listen(server: Server) {
  await new Promise<void>(resolve => {
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  assert.ok(address !== null && typeof address === "object");
  return `http://127.0.0.1:${address.port}`;
}

describe("setup exe downloads", () => {
  const releases = { releases: [{ version: "0.9.0" }, { version: "0.10.0" }, { version: "0.2.0" }] };
  const counter = createFakeCounter();
  const servers: Server[] = [];
  let directory = "";
  let origin = "";
  let failingOrigin = "";

  before(async () => {
    directory = await mkdtemp(join(tmpdir(), "setup-downloads-"));
    const feedDirectory = join(directory, TOKEN, APP);
    await mkdir(feedDirectory, { recursive: true });
    for (const file of ["cyber-journeys-0.10.0.exe", "cyber-journeys-setup.exe", "cyber-journeys-1.0.0.zip"]) {
      await writeFile(join(feedDirectory, file), CONTENT);
    }
    await writeFile(join(feedDirectory, "releases.json"), JSON.stringify(releases));
    const counted = createUpdateServer({
      rootDirectory: directory,
      token: TOKEN,
      app: APP,
      releaseName: RELEASE_NAME,
      counter
    });
    const failing = createUpdateServer({
      rootDirectory: directory,
      token: TOKEN,
      app: APP,
      releaseName: RELEASE_NAME,
      counter: {
        increment: () => Promise.reject(new Error("bucket down")),
        read: () => Promise.reject(new Error("bucket down"))
      }
    });
    servers.push(counted, failing);
    origin = await listen(counted);
    failingOrigin = await listen(failing);
  });

  after(async () => {
    for (const server of servers) {
      server.close();
    }
    await rm(directory, {
      recursive: true,
      force: true
    });
  });

  async function countAfter(send: () => Promise<Response>) {
    const countBefore = counter.state.count;
    const response = await send();
    await response.arrayBuffer();
    await delay(SETTLE_MS);
    return counter.state.count - countBefore;
  }

  test("latest redirects to the newest pinned setup, uncached and uncounted", async () => {
    const response = await fetch(`${origin}${FEED}/latest`, { redirect: "manual" });
    assert.equal(response.status, STATUS.FOUND);
    assert.equal(response.headers.get("location"), INSTALLER);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(await countAfter(() => Promise.resolve(response)), 0);
  });

  test("following latest counts the download once", async () => {
    assert.equal(await countAfter(() => fetch(`${origin}${FEED}/latest`)), 1);
  });

  test("a setup exe is an uncached attachment and counted once", async () => {
    const response = await fetch(`${origin}${INSTALLER}`);
    assert.equal(response.status, STATUS.OK);
    assert.equal(response.headers.get("content-type"), "application/vnd.microsoft.portable-executable");
    assert.equal(response.headers.get("content-disposition"), 'attachment; filename="cyber-journeys-0.10.0.exe"');
    assert.equal(response.headers.get("cache-control"), "no-cache");
    await delay(SETTLE_MS);
    assert.equal(await countAfter(() => fetch(`${origin}${FEED}/cyber-journeys-setup.exe`)), 1);
  });

  test("a range from the first byte counts, a resumed range does not", async () => {
    assert.equal(
      await countAfter(() =>
        fetch(`${origin}${INSTALLER}`, {
          headers: {
            Range: "bytes=0-"
          }
        })
      ),
      1
    );
    assert.equal(
      await countAfter(() =>
        fetch(`${origin}${INSTALLER}`, {
          headers: {
            Range: "bytes=4-"
          }
        })
      ),
      0
    );
    assert.equal(
      await countAfter(() =>
        fetch(`${origin}${INSTALLER}`, {
          headers: {
            Range: "bytes=-4"
          }
        })
      ),
      0
    );
  });

  test("HEAD and a bot are not counted", async () => {
    assert.equal(await countAfter(() => fetch(`${origin}${INSTALLER}`, { method: "HEAD" })), 0);
    assert.equal(
      await countAfter(() =>
        fetch(`${origin}${INSTALLER}`, {
          headers: {
            "User-Agent": BOT_AGENT
          }
        })
      ),
      0
    );
  });

  test("the zip and the feed are not counted", async () => {
    for (const file of ["cyber-journeys-1.0.0.zip", "releases.json"]) {
      const response = await fetch(`${origin}${FEED}/${file}`);
      assert.equal(response.status, STATUS.OK);
      assert.equal(response.headers.get("content-disposition"), null);
      assert.equal(await countAfter(() => Promise.resolve(response)), 0);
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
    assert.deepEqual(await response.json(), { count: counter.state.count });
  });

  test("latest answers 404 when the newest version has no setup exe", async () => {
    await writeFile(join(directory, TOKEN, APP, "releases.json"), JSON.stringify({ releases: [{ version: "2.0.0" }] }));
    const response = await fetch(`${origin}${FEED}/latest`, { redirect: "manual" });
    assert.equal(response.status, STATUS.NOT_FOUND);
  });
});
