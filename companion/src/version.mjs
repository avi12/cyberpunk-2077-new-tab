import { APP_DIR } from "./identity.mjs";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/** The app ships and is versioned on its own, so its own manifest is the only place this lives. */
export const { version: VERSION, name: APP_NAME } = JSON.parse(
  readFileSync(join(APP_DIR, "package.json"), "utf8")
);
