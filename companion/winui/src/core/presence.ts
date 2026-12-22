import net from "node:net";
import { setTimeout as sleep } from "node:timers/promises";

import { isPermissionDenied } from "./errors.ts";
import { IDENTITY } from "./identity.ts";

export const PIPE_PREFIX = "\\\\.\\pipe\\";

/** `\\.\pipe\com.avi12.cyber_journeys.presence`, derived from the host name */
export const PRESENCE_PIPE_NAME = `${PIPE_PREFIX}${IDENTITY.hostName}.presence`;

/** The one-word protocol: a request is one short word, and anything else is read as a probe */
const PresenceWord = {
  VERSION: "version",
  PID: "pid",
  STOP: "stop"
} as const;

type PresenceWord = (typeof PresenceWord)[keyof typeof PresenceWord];

const STOP_ACKNOWLEDGED = "stopping";

/** A pipe that exists answers in about a millisecond, so a wait this long has already failed */
const ANSWER_TIMEOUT_MILLISECONDS = 500;

const SETTLE_TIMEOUT_MILLISECONDS = 5000;

const SETTLE_POLL_MILLISECONDS = 100;

const STARTED_POLL_MILLISECONDS = 250;

const REQUEST_BUFFER_BYTES = 64;

const DIGITS_ONLY = /^[0-9]+$/;

function connect({ pipeName, timeoutMilliseconds }: { pipeName: string; timeoutMilliseconds: number }) {
  return new Promise<net.Socket | undefined>(resolve => {
    const socket = net.connect(pipeName);
    const timer = setTimeout(() => {
      socket.destroy();
      resolve(undefined);
    }, timeoutMilliseconds);
    socket.once("connect", () => {
      clearTimeout(timer);
      socket.on("error", () => {});
      resolve(socket);
    });
    socket.once("error", () => {
      clearTimeout(timer);
      resolve(undefined);
    });
  });
}

/** The first thing the socket says, or "" when it closes without saying anything or after `timeoutMilliseconds` */
function readWord({ socket, timeoutMilliseconds }: { socket: net.Socket; timeoutMilliseconds: number }) {
  return new Promise<string>(resolve => {
    const timer = setTimeout(() => resolve(""), timeoutMilliseconds);
    socket.once("data", chunk => {
      clearTimeout(timer);
      resolve(decodeWord(chunk));
    });
    socket.once("close", () => {
      clearTimeout(timer);
      resolve("");
    });
  });
}

function decodeWord(chunk: string | Buffer) {
  return Buffer.from(chunk).subarray(0, REQUEST_BUFFER_BYTES).toString("utf8");
}

function isProcessAlive(processId: number) {
  try {
    process.kill(processId, 0);

    return true;
  } catch (error) {
    return isPermissionDenied(error);
  }
}

/**
 * Whether the app is running, answered by a named pipe, which Windows destroys with the process
 * that owns it; the same connection carries version, pid and stop requests
 */
export function createPresence({
  pipeName = PRESENCE_PIPE_NAME,
  version = IDENTITY.version,
  processId = process.pid
}: {
  pipeName?: string;
  version?: string;
  processId?: number;
} = {}) {
  let server: net.Server | undefined;
  let onStopRequested: (() => void) | undefined;
  const sockets = new Set<net.Socket>();

  function serve(socket: net.Socket) {
    sockets.add(socket);
    socket.on("error", () => {});
    socket.on("close", () => sockets.delete(socket));
    socket.once("data", chunk => {
      const request = decodeWord(chunk);
      const isRequestIsPresenceWordVersion = request === PresenceWord.VERSION;
      if (isRequestIsPresenceWordVersion) {
        socket.end(version);

        return;
      }

      const isRequestIsPresenceWordPid = request === PresenceWord.PID;
      if (isRequestIsPresenceWordPid) {
        socket.end(String(processId));

        return;
      }

      const isRequestIsnotPresenceWordStop = request !== PresenceWord.STOP;
      if (isRequestIsnotPresenceWordStop) {
        socket.end();

        return;
      }

      // Acknowledged first and quit second, or an app that exits on the spot takes the answer with it
      socket.end(STOP_ACKNOWLEDGED, () => onStopRequested?.());
    });
  }

  /** One question, one connection, one answer, and "" for every way of failing */
  async function ask(word: PresenceWord) {
    const socket = await connect({
      pipeName,
      timeoutMilliseconds: ANSWER_TIMEOUT_MILLISECONDS
    });
    const isSocketIsMissing2 = socket === undefined;
    if (isSocketIsMissing2) {
      return "";
    }

    const answer = readWord({
      socket,
      timeoutMilliseconds: SETTLE_TIMEOUT_MILLISECONDS
    });
    socket.write(word);
    const text = await answer;
    socket.destroy();

    return text;
  }

  /** Every way of not being answered is false, because none of them is an app that is running */
  async function isRunning() {
    const socket = await connect({
      pipeName,
      timeoutMilliseconds: ANSWER_TIMEOUT_MILLISECONDS
    });
    socket?.destroy();

    return socket !== undefined;
  }

  /** Claims the pipe and answers on it; false when somebody else holds it */
  function hold(onStop: () => void) {
    onStopRequested = onStop;
    const candidate = net.createServer(serve);

    return new Promise<boolean>(resolve => {
      candidate.once("error", () => resolve(false));
      candidate.listen(pipeName, () => {
        server = candidate;
        resolve(true);
      });
    });
  }

  /** Letting go of the pipe, which is what lets the process end; safe to call twice */
  function release() {
    server?.close();
    server = undefined;
    for (const socket of sockets) {
      socket.destroy();
    }
  }

  /** Waits for presence to read as `isRunningWanted`; false when the deadline passes with it still the other way */
  async function waitUntilRunning(isRunningWanted: boolean) {
    const deadline = Date.now() + SETTLE_TIMEOUT_MILLISECONDS;
    while (Date.now() < deadline) {
      const isAwaitIsRunningIsIsRunningWanted = (await isRunning()) === isRunningWanted;
      if (isAwaitIsRunningIsIsRunningWanted) {
        return true;
      }

      await sleep(SETTLE_POLL_MILLISECONDS);
    }

    return false;
  }

  /** Asks whatever holds presence to quit; true only once it has acknowledged */
  async function requestStop() {
    return (await ask(PresenceWord.STOP)) === STOP_ACKNOWLEDGED;
  }

  /** Sleeps until an app holds presence (at once when one does); false when `portClosed` aborts first */
  async function waitUntilStarted(portClosed: AbortSignal) {
    while (!(await isRunning())) {
      if (portClosed.aborted) {
        return false;
      }

      await sleep(STARTED_POLL_MILLISECONDS, undefined, { signal: portClosed }).catch(() => {});
    }

    return true;
  }

  /** The process holding presence, or undefined when nothing answers or it is already gone */
  async function runningProcess() {
    const answer = await ask(PresenceWord.PID);
    const isProcessId = DIGITS_ONLY.test(answer);
    const processIdentifier = isProcessId ? Number(answer) : undefined;
    const isUnknown = processIdentifier === undefined;
    if (isUnknown) {
      return undefined;
    }

    return isProcessAlive(processIdentifier) ? processIdentifier : undefined;
  }

  /**
   * Holds a connection open to the app; `onStopped` is called when the app quits (Windows closes the
   * connection with its pipe), however it ends. Undefined when nothing answers, which is left to the
   * caller's next check rather than taken as a stop
   */
  async function watchApp(onStopped: () => void) {
    const socket = await connect({
      pipeName,
      timeoutMilliseconds: ANSWER_TIMEOUT_MILLISECONDS
    });
    const isSocketIsMissing = socket === undefined;
    if (isSocketIsMissing) {
      return undefined;
    }

    let isClosedByCaller = false;
    socket.once("close", () => {
      if (!isClosedByCaller) {
        onStopped();
      }
    });

    return {
      close() {
        isClosedByCaller = true;
        socket.destroy();
      }
    };
  }

  /** The version of the app that holds the pipe, or "" when nothing does */
  function runningVersion() {
    return ask(PresenceWord.VERSION);
  }

  return {
    hold,
    release,
    isRunning,
    ask,
    requestStop,
    waitUntilRunning,
    waitUntilStarted,
    runningProcess,
    runningVersion,
    watchApp
  };
}

export type PresenceClient = ReturnType<typeof createPresence>;
