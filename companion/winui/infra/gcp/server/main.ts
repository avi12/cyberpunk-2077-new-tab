import process from "node:process";

import { createStorageCounter } from "./download-counter.ts";
import { createUpdateServer } from "./static-server.ts";

const APP = "journeys";
const RELEASE_NAME = "cyber-journeys";
const DEFAULT_PORT = 8080;
const DEFAULT_ROOT_DIRECTORY = "/feed";
const DEFAULT_COUNTER_OBJECT = "downloads.json";
const SHUTDOWN_SIGNAL = "SIGTERM";
const TOKEN_PATTERN = /^[0-9a-f]{32}$/u;

const TOKEN = process.env["UPDATE_TOKEN"] ?? "";
if (!TOKEN_PATTERN.test(TOKEN)) {
  throw new Error("UPDATE_TOKEN must be 32 lowercase hex digits");
}

const COUNTER_BUCKET = process.env["COUNTER_BUCKET"] ?? "";
const counter =
  COUNTER_BUCKET === ""
    ? undefined
    : createStorageCounter({
        bucket: COUNTER_BUCKET,
        object: process.env["COUNTER_OBJECT"] ?? DEFAULT_COUNTER_OBJECT
      });

const server = createUpdateServer({
  rootDirectory: process.env["FEED_DIRECTORY"] ?? DEFAULT_ROOT_DIRECTORY,
  token: TOKEN,
  app: APP,
  releaseName: RELEASE_NAME,
  ...(counter === undefined ? {} : { counter })
}).listen(Number(process.env["PORT"] ?? DEFAULT_PORT));

// Cloud Run sends SIGTERM before it stops an instance: the counts it still holds are written first
process.once(SHUTDOWN_SIGNAL, async () => {
  server.close();
  await counter?.flush().catch((error: unknown) => {
    console.error("Download count flush failed", error);
  });
  process.exit(0);
});
