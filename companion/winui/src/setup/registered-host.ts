import { spawn } from "node:child_process";
import type { Readable, Writable } from "node:stream";

import { z } from "zod";

import { frame, readFirstMessage } from "#src/core/native-message.ts";
import { CompanionAnswerField, CompanionRequestField, CompanionRequestKind } from "#src/core/shared.ts";
import { isText } from "#src/core/zod-guard.ts";

import { resolveContext } from "./context.ts";
import type { SetupOptions } from "./context.ts";
import { hostEntryIn } from "./host-manifest.ts";

const REPLY_TIMEOUT_MILLISECONDS = 5000;
const HOST_ARGUMENT = "host";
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

export type SpawnHost = (command: HostCommand) => HostProcess;

export type VersionAnswer = { version: string } | { error: string };

export type AskOptions = SetupOptions & {
  spawnHost?: SpawnHost;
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
        args: [HOST_ARGUMENT],
        isVerbatim: false
      };
}

function registeredLauncher({ manifestPath, options }: { manifestPath: string; options: SetupOptions }) {
  const context = resolveContext(options);
  const isUnregistered = manifestPath.length === 0;
  if (isUnregistered) {
    return { error: "nothing is registered with Edge" };
  }

  if (!context.fs.existsSync(manifestPath)) {
    return { error: "the registered manifest is gone" };
  }

  const launcher = hostEntryIn({
    filePath: manifestPath,
    fs: context.fs
  });
  const hasNoLauncher = launcher.length === 0;
  if (hasNoLauncher) {
    return { error: "the registered manifest names no launcher" };
  }

  if (!context.fs.existsSync(launcher)) {
    return { error: `the launcher it names is gone - ${launcher}` };
  }

  return { launcher };
}

function tryStart({ spawnHost, launcher }: { spawnHost: SpawnHost; launcher: string }) {
  try {
    return spawnHost(hostCommandFor(launcher));
  } catch {
    return undefined;
  }
}

function parseMessage(reply: string) {
  try {
    const parsed = messageShape.safeParse(JSON.parse(reply));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

function versionFrom(reply: string | undefined) {
  const isEmpty = reply === undefined || reply.length === 0;
  if (isEmpty) {
    return { error: "the host answered nothing" };
  }

  const message = parseMessage(reply);
  const isMessage = message !== undefined;
  if (!isMessage) {
    return { error: "the host answered something that is not a message" };
  }

  const version = message[CompanionAnswerField.VERSION];
  return isText(version) ? { version } : { error: "the host answered nothing a version could be read out of" };
}

function awaitReply({ host, timeoutMilliseconds }: { host: HostProcess; timeoutMilliseconds: number }) {
  return new Promise<VersionAnswer>(resolve => {
    const timer = setTimeout(() => {
      resolve({ error: `the host did not answer within ${timeoutMilliseconds}ms` });
    }, timeoutMilliseconds);
    host.once("error", () => {
      resolve({ error: "the host would not start" });
    });
    host.stdin.on("error", () => undefined);
    host.stdin.write(frame(VERSION_REQUEST));
    readFirstMessage({ stream: host.stdout })
      .then(
        reply => {
          resolve(versionFrom(reply));
        },
        () => {
          resolve({ error: "the host answered nothing" });
        }
      )
      .finally(() => {
        clearTimeout(timer);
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
  const host = tryStart({
    spawnHost,
    launcher: resolved.launcher
  });
  const hasStarted = host !== undefined;
  if (!hasStarted) {
    return { error: "the host would not start" };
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
