import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach } from "node:test";

const cleanups: (() => unknown)[] = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).toReversed()) {
    await cleanup();
  }
});

/** Runs `cleanup` once the current test is over, passed or failed; the last one registered runs first */
export function cleanUpLater(cleanup: () => unknown) {
  cleanups.push(cleanup);
}

/** A temp folder that is removed once the current test is over */
export function createTemporaryDirectory(prefix: string) {
  const root = mkdtempSync(path.join(tmpdir(), prefix));
  cleanUpLater(() =>
    rmSync(root, {
      recursive: true,
      force: true
    })
  );

  return root;
}
