import { spawn } from "node:child_process";
import type { Readable, Writable } from "node:stream";

import { z } from "zod";

import { COMMAND } from "#src/cli/command.ts";
import { frame, readFirstMessage } from "#src/core/native-message.ts";
import { CompanionAnswerField, CompanionRequestField, CompanionRequestKind } from "#src/core/shared.ts";

import { resolveContext } from "./context.ts";
import type { SetupOptions } from "./context.ts";
import { hostEntryIn } from "./host-manifest.ts";

const REPLY_TIMEOUT_MILLISECONDS = 5000;
const WOULD_NOT_START = "the host would not start";
const VERSION_REQUEST = JSON.stringify({ [CompanionRequestField.KIND]: CompanionRequestKind.VERSION });
const messageShape = z.record(z.string(), z.unknown());
const BATCH_PATTERN = /\.(?:bat|cmd)$/iu;

export interface HostProcess {
  readonly stdin: Writable;
  readonly stdout: Readable;
  kill(): boolean;
  once(event: "error", listener: () => void): unknown;
}

export interface HostCommand {
  file: string;
  args: string[];
  isVerbatim: boolean;
}

export type VersionAnswer = { version: string } | { error: string };

export type AskOptions = SetupOptions & {
  spawnHost?: (command: HostCommand) => HostProcess;
  timeoutMilliseconds?: number;
};

function spawnReal({ file, args, isVerbatim }: HostCommand) {
  return spawn(file, args, {
    windowsHide: true,
    windowsVerbatimArguments: isVerbatim,
    stdio: ["pipe", "pipe", "pipe"]
  });
}

function hostCommandFor(launcher: string) {
  const isBatch = BATCH_PATTERN.test(launcher);
  return isBatch
    ? {
        file: "cmd.exe",
        args: ["/c", `""${launcher}""`],
        isVerbatim: true
      }
    : {
        file: launcher,
        args: [COMMAND.HOST],
        isVerbatim: false
      };
}

function registeredLauncher({ manifestPath, options }: { manifestPath: string; options: SetupOptions }) {
  const { fs } = resolveContext(options);
  if (!manifestPath) {
    return { error: "nothing is registered with Edge" };
  }

  if (!fs.existsSync(manifestPath)) {
    return { error: "the registered manifest is gone" };
  }

  const launcher = hostEntryIn({
    filePath: manifestPath,
    fs
  });
  if (!launcher) {
    return { error: "the registered manifest names no launcher" };
  }

  if (!fs.existsSync(launcher)) {
    return { error: `the launcher it names is gone - ${launcher}` };
  }

  return { launcher };
}

function versionFrom(reply: string | undefined) {
  if (!reply) {
    return { error: "the host answered nothing" };
  }

  try {
    const version = messageShape.parse(JSON.parse(reply))[CompanionAnswerField.VERSION];
    return typeof version === "string"
      ? { version }
      : { error: "the host answered nothing a version could be read out of" };
  } catch {
    return { error: "the host answered something that is not a message" };
  }
}

function awaitReply({ host, timeoutMilliseconds }: { host: HostProcess; timeoutMilliseconds: number }) {
  return new Promise<VersionAnswer>(resolve => {
    const timer = setTimeout(() => {
      resolve({ error: `the host did not answer within ${timeoutMilliseconds}ms` });
    }, timeoutMilliseconds);
    host.once("error", () => {
      resolve({ error: WOULD_NOT_START });
    });
    host.stdin.on("error", () => undefined);
    host.stdin.write(frame(VERSION_REQUEST));
    void readFirstMessage({ stream: host.stdout }).then(reply => {
      clearTimeout(timer);
      resolve(versionFrom(reply));
    });
  });
}

/**
 * Starts the host the registered manifest names, the way Edge does, and asks
 * it its version; answers with the version or the reason it could not be
 * asked, within five seconds, and always stops the host afterwards
 */
export async function askRegisteredHostVersion({
  manifestPath,
  options = {}
}: {
  manifestPath: string;
  options?: AskOptions;
}) {
  const resolved = registeredLauncher({
    manifestPath,
    options
  });
  const hasFailed = resolved.error !== undefined;
  if (hasFailed) {
    return resolved;
  }

  const { spawnHost = spawnReal, timeoutMilliseconds = REPLY_TIMEOUT_MILLISECONDS } = options;
  let host: HostProcess;
  try {
    host = spawnHost(hostCommandFor(resolved.launcher));
  } catch {
    return { error: WOULD_NOT_START };
  }

  try {
    return await awaitReply({
      host,
      timeoutMilliseconds
    });
  } finally {
    host.kill();
  }
}
