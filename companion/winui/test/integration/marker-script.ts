import { writeFileSync } from "node:fs";

const SETTLE_MILLISECONDS = 1500;

writeFileSync(
  String(process.env["CJ_IT_MARKER"]),
  JSON.stringify({
    argv: process.argv,
    pid: process.pid
  })
);
setTimeout(() => undefined, SETTLE_MILLISECONDS);
