import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after } from "node:test";

import { createUpdateServer } from "#infra/gcp/server/static-server.ts";

export const TOKEN = "0123456789abcdef0123456789abcdef";
const APP = "journeys";
export const FEED = `/${TOKEN}/${APP}`;
export const CONTENT = "0123456789";

/** A feed folder holding `files`, kept for the whole test file, and a way to serve it on a free port */
export function createFeed(files: Record<string, string>) {
  const rootDirectory = mkdtempSync(join(tmpdir(), "update-server-"));
  after(() =>
    rmSync(rootDirectory, {
      recursive: true,
      force: true
    })
  );
  const feedDirectory = join(rootDirectory, TOKEN, APP);
  mkdirSync(feedDirectory, { recursive: true });
  for (const [name, content] of Object.entries(files)) {
    writeFileSync(join(feedDirectory, name), content);
  }

  return {
    rootDirectory,
    feedDirectory,
    /** The origin of a server of this feed, closed with the test file */
    async serve(options: Pick<Parameters<typeof createUpdateServer>[0], "counter"> = {}) {
      const server = createUpdateServer({
        rootDirectory,
        token: TOKEN,
        app: APP,
        releaseName: "cyber-journeys",
        ...options
      });
      after(() => server.close());
      await once(server.listen(0, "127.0.0.1"), "listening");
      const address = server.address();
      assert.ok(address !== null && typeof address === "object");
      return `http://127.0.0.1:${address.port}`;
    }
  };
}
