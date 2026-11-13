import net from "node:net";

import { IDENTITY } from "#src/core/identity.ts";
import { PIPE_PREFIX } from "#src/core/presence.ts";

/** `\\.\pipe\com.avi12.cyber_journeys.picker`, held by the process that has the picker open */
export const PICKER_PIPE_NAME = `${PIPE_PREFIX}${IDENTITY.hostName}.picker`;

/** The one word a second launch says to the open picker */
export const FOCUS_WORD = "focus";

const ADDRESS_IN_USE = "EADDRINUSE";
const CONNECT_TIMEOUT_MILLISECONDS = 1000;

/**
 * One picker per session, however many clicks asked for it: the process that
 * holds the pipe is the picker, and a later launch asks it to come forward
 */
export function createPickerGuard({ pipeName = PICKER_PIPE_NAME }: { pipeName?: string } = {}) {
  let server: net.Server | undefined = undefined;

  return {
    /** Whether this process is now the picker; the one that is not asks the other to focus */
    claim(onFocus: () => void) {
      return new Promise<boolean>((resolve, reject) => {
        const candidate = net.createServer(socket => {
          socket.on("error", () => undefined);
          socket.once("data", chunk => {
            const isFocusRequest = chunk.toString("utf8").trim() === FOCUS_WORD;
            if (isFocusRequest) {
              onFocus();
            }

            socket.end();
          });
        });
        candidate.once("error", (error: NodeJS.ErrnoException) => {
          const isHeldElsewhere = error.code === ADDRESS_IN_USE;
          if (isHeldElsewhere) {
            resolve(false);
            return;
          }

          reject(error);
        });
        candidate.listen(pipeName, () => {
          server = candidate;
          resolve(true);
        });
      });
    },
    askFocus() {
      return new Promise<boolean>(resolve => {
        const socket = net.connect(pipeName);
        const timer = setTimeout(() => {
          socket.destroy();
          resolve(false);
        }, CONNECT_TIMEOUT_MILLISECONDS);
        socket.on("error", () => {
          clearTimeout(timer);
          resolve(false);
        });
        socket.once("connect", () => {
          socket.write(FOCUS_WORD, () => {
            clearTimeout(timer);
            socket.end();
            resolve(true);
          });
        });
      });
    },
    release() {
      server?.close();
      server = undefined;
    }
  };
}

export type PickerGuard = ReturnType<typeof createPickerGuard>;
