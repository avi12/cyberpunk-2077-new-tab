import { fstatSync } from "node:fs";
import { Socket } from "node:net";

const MessageKind = {
  INFORMATION: "information",
  ERROR: "error"
} as const;
export type MessageKind = (typeof MessageKind)[keyof typeof MessageKind];

interface ReportOptions {
  isConsoleAttached?: () => boolean;
  writeOut?: (text: string) => void;
  writeError?: (text: string) => void;
  showMessage?: (message: { title: string; text: string; kind: MessageKind }) => void;
}

/**
 * Whether an output descriptor goes somewhere a reader can see: a terminal, a file or a pipe (a redirect). With
 * nothing handed to the process, as when a window launches it, it is neither, and the words go in a message box
 */
export function isDescriptorReachable({
  isTerminal,
  kindOf
}: {
  isTerminal: boolean;
  kindOf():
    | {
        isFile: boolean;
        isPipe: boolean;
      }
    | undefined;
}) {
  if (isTerminal) {
    return true;
  }

  const kind = kindOf();
  return kind !== undefined && (kind.isFile || kind.isPipe);
}

function isReachable(stream: typeof process.stdout | typeof process.stderr) {
  return isDescriptorReachable({
    isTerminal: stream.isTTY === true,
    kindOf() {
      try {
        const stats = fstatSync(stream.fd);
        return {
          isFile: stats.isFile(),
          // On Windows `fstat` reports a pipe as neither a file nor a FIFO, but Node gives a pipe a `Socket` for its stream
          isPipe: stats.isFIFO() || stream instanceof Socket
        };
      } catch {
        return undefined;
      }
    }
  });
}

/**
 * Saying something to whoever ran the app: lines go to the console when there
 * is one (asked once, late), and otherwise are collected and shown together by
 * `showMessage` when `finish` is called; `showMessage` does nothing by default
 */
export function createReport({
  isConsoleAttached = () => isReachable(process.stdout) || isReachable(process.stderr),
  writeOut = text => process.stdout.write(`${text}\n`),
  writeError = text => process.stderr.write(`${text}\n`),
  showMessage = () => undefined
}: ReportOptions = {}) {
  const lines: string[] = [];
  let isConsole: boolean | undefined = undefined;
  function isAttached() {
    isConsole ??= isConsoleAttached();
    return isConsole;
  }

  return {
    line(text: string) {
      lines.push(text);

      if (isAttached()) {
        writeOut(text);
      }
    },
    finish(title: string) {
      const shouldShow = !isAttached() && lines.length > 0;
      if (shouldShow) {
        showMessage({
          title,
          text: lines.join("\n"),
          kind: MessageKind.INFORMATION
        });
      }

      lines.length = 0;
    },
    failure({ title, message }: { title: string; message: string }) {
      if (isAttached()) {
        writeError(message);
        return;
      }

      showMessage({
        title,
        text: message,
        kind: MessageKind.ERROR
      });
    }
  };
}
