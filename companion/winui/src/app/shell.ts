import { spawn } from "node:child_process";
import type { SpawnOptions } from "node:child_process";
import { basename } from "node:path";

import { describeError } from "#src/core/errors.ts";

const EXPLORER = "explorer.exe";
const NODE_EXECUTABLE = "node.exe";
const NODE_FLAGS = ["--disable-warning=ExperimentalWarning", "--enable-source-maps"];

export type SpawnProcess = (options: { file: string; args: string[]; spawnOptions: SpawnOptions }) => {
  once(event: "error", listener: (error: Error) => void): unknown;
  unref(): void;
};

function spawnReal({ file, args, spawnOptions }: Parameters<SpawnProcess>[0]) {
  return spawn(file, args, spawnOptions);
}

/**
 * Run by plain Node the executable is `node.exe` and the app is the script
 * after it; packaged, the executable is the app itself
 */
export function entryArguments({
  executablePath = process.execPath,
  argv = process.argv
}: {
  executablePath?: string;
  argv?: readonly string[];
} = {}) {
  const isNode = basename(executablePath).toLowerCase() === NODE_EXECUTABLE;
  const script = argv[1];
  const isScriptMissing = !isNode || script === undefined;
  if (isScriptMissing) {
    return [];
  }

  return [...NODE_FLAGS, script];
}

/**
 * Every way this app starts something else; nothing is waited on or believed
 * in, and a target that will not start is a line in the log
 */
export function createShell({
  log,
  spawnProcess = spawnReal,
  entry = entryArguments()
}: {
  log(message: string): void;
  spawnProcess?: SpawnProcess;
  entry?: readonly string[];
}) {
  function launch({
    file,
    args,
    described,
    spawnOptions
  }: {
    file: string;
    args: string[];
    described: string;
    spawnOptions: SpawnOptions;
  }) {
    try {
      const child = spawnProcess({
        file,
        args,
        spawnOptions
      });
      child.once("error", error => log(`could not start ${described} - ${error.message}`));
      child.unref();
    } catch (error) {
      const message = describeError(error);
      log(`could not start ${described} - ${message}`);
    }
  }

  return {
    /** This app again, with a word, detached from whoever asked */
    start({ executable, argument }: { executable: string; argument: string }) {
      const isNodeTarget = basename(executable).toLowerCase() === NODE_EXECUTABLE;
      launch({
        file: executable,
        args: isNodeTarget ? [...entry, argument] : [argument],
        described: `${executable} ${argument}`,
        spawnOptions: {
          detached: true,
          stdio: "ignore",
          windowsHide: true
        }
      });
    },
    /** A link, a file, a folder or a settings page, handed to whatever Windows opens it with */
    open(target: string) {
      launch({
        file: EXPLORER,
        args: [target],
        described: target,
        spawnOptions: {
          stdio: "ignore",
          windowsHide: true
        }
      });
    },
    /** A file shown where it lives, with Explorer selecting it */
    reveal(filePath: string) {
      launch({
        file: EXPLORER,
        args: [`/select,"${filePath}"`],
        described: filePath,
        spawnOptions: {
          stdio: "ignore",
          windowsVerbatimArguments: true
        }
      });
    }
  };
}
