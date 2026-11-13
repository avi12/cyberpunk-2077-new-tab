import process from "node:process";

import { createUpdateServer } from "./static-server.ts";

const APP = "journeys";
const DEFAULT_PORT = 8080;
const DEFAULT_ROOT_DIRECTORY = "/feed";
const TOKEN_PATTERN = /^[0-9a-f]{32}$/u;

const TOKEN = process.env["UPDATE_TOKEN"] ?? "";
if (!TOKEN_PATTERN.test(TOKEN)) {
  throw new Error("UPDATE_TOKEN must be 32 lowercase hex digits");
}

createUpdateServer({
  rootDirectory: process.env["FEED_DIRECTORY"] ?? DEFAULT_ROOT_DIRECTORY,
  token: TOKEN,
  app: APP
}).listen(Number(process.env["PORT"] ?? DEFAULT_PORT));
