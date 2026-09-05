/**
 * Whether the app is running, answered by something that cannot go stale.
 *
 * A flag file outlives whoever wrote it, so a crash leaves it saying "running" forever. A named pipe
 * cannot lie the same way: Windows destroys the pipe with the process that owns it, so the name is
 * gone the moment its owner is, whether it quit politely or was killed outright. Connecting to it is
 * therefore the whole answer - and it is `node:net` and nothing else, which keeps the packaged
 * payload to `src/` plus `node.exe`.
 *
 * The same connection carries a stop request, because a live endpoint is already the one thing that
 * can be asked to quit, and asking beats killing: the app has a tray icon to take down on its way
 * out.
 */

import { HOST_NAME } from "./identity.mjs";
import { connect, createServer } from "node:net";

/** Derived from the host name, so the app is never called two different things. */
const PRESENCE_PIPE = `\\\\.\\pipe\\${HOST_NAME}.presence`;

/** A pipe that exists answers in about a millisecond, so a wait this long has already failed. */
const ANSWER_TIMEOUT_MS = 500;

const STOP_REQUEST = "stop";
const STOP_ACKNOWLEDGED = "stopping";

/**
 * What a caller gets when someone else already holds presence. `release` is a no-op rather than
 * missing, so a caller may always call it without first asking which handle it is holding.
 */
const NOT_HELD = {
  isHeld: false,
  release: () => Promise.resolve()
};

function closeServer(server) {
  return new Promise(resolve => server.close(() => resolve()));
}

/**
 * A probe connects and leaves without saying anything, so the only thing worth reading off a
 * connection is a stop request. An app that passed no way to be stopped does not acknowledge one,
 * which is the truth: quitting is the owning app's business, not this module's.
 */
function serveConnection({ socket, onStopRequested }) {
  socket.on("error", () => {});
  socket.on("data", data => {
    if (!onStopRequested || data.toString("utf8") !== STOP_REQUEST) {
      socket.end();
      return;
    }

    // Acknowledged first and quit second, or an app that exits on the spot takes the answer with it.
    socket.end(STOP_ACKNOWLEDGED, () => onStopRequested());
  });
}

/**
 * Claims the presence pipe and keeps the process alive for as long as it is held, which is what
 * being a resident app amounts to. Releasing it lets the process end.
 *
 * A second copy starting is an ordinary thing for a person to do - launching the app twice - so it
 * resolves `isHeld: false` rather than rejecting: the caller reads a field and exits, instead of
 * having to catch an exception to find out it did nothing wrong.
 */
export function holdPresence({ onStopRequested } = {}) {
  return new Promise(resolve => {
    const server = createServer(socket => serveConnection({
      socket,
      onStopRequested
    }));

    // Only the first settlement counts, so this is both "the pipe is taken" and, once presence is
    // held, the handler that keeps a later pipe error from taking the app down with it.
    server.on("error", () => resolve(NOT_HELD));
    server.listen(PRESENCE_PIPE, () => resolve({
      isHeld: true,
      release: () => closeServer(server)
    }));
  });
}

/**
 * One question, one connection, one answer, and never a wait without an end. Every way of not being
 * answered - no pipe, an error, a hang up, a silence - is `false`, because none of them is an app
 * that is running.
 *
 * All three endings are needed. The timeout alone would miss a connection the other end closes
 * without a word, because closing stops the socket's idle timer along with everything else; `close`
 * alone would miss an app that holds the line open and says nothing.
 */
function askPresence(handleConnection) {
  return new Promise(resolve => {
    const socket = connect(PRESENCE_PIPE);
    function settle(answer) {
      socket.destroy();
      resolve(answer);
    }

    socket.setTimeout(ANSWER_TIMEOUT_MS, () => settle(false));
    socket.once("error", () => settle(false));
    socket.once("close", () => settle(false));
    socket.once("connect", () => handleConnection({
      socket,
      settle
    }));
  });
}

export function isRunning() {
  return askPresence(({ settle }) => settle(true));
}

/**
 * Asks whatever holds presence to quit. True only once it has acknowledged, so a running app with no
 * way to be stopped reports as exactly that rather than as a stop that quietly did nothing.
 */
export function requestStop() {
  return askPresence(({ socket, settle }) => {
    socket.once("data", data => settle(data.toString("utf8") === STOP_ACKNOWLEDGED));
    socket.write(STOP_REQUEST);
  });
}
