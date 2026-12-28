import { fstatSync } from "node:fs";
import { Socket } from "node:net";

const STDOUT_DESCRIPTOR = 1;
const STDERR_DESCRIPTOR = 2;

const MessageKind = {
  INFORMATION: "information",
  ERROR: "error"
} as const;
export type MessageKind = (typeof MessageKind)[keyof typeof MessageKind];

export interface ReportOptions {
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

/** On Windows `fstat` reports a pipe as neither a file nor a FIFO, but Node gives a pipe a `Socket` for its stream */
function isPipeStream(descriptor: number) {
  const stream = descriptor === STDOUT_DESCRIPTOR ? process.stdout : process.stderr;
  return stream instanceof Socket;
}

function kindOfDescriptor(descriptor: number) {
  try {
    const stats = fstatSync(descriptor);
    return {
      isFile: stats.isFile(),
      isPipe: stats.isFIFO() || isPipeStream(descriptor)
    };
  } catch {
    return undefined;
  }
}

function hasConsole() {
  return (
    isDescriptorReachable({
      isTerminal: process.stdout.isTTY === true,
      kindOf: () => kindOfDescriptor(STDOUT_DESCRIPTOR)
    }) ||
    isDescriptorReachable({
      isTerminal: process.stderr.isTTY === true,
      kindOf: () => kindOfDescriptor(STDERR_DESCRIPTOR)
    })
  );
}

function writeOutReal(text: string) {
  process.stdout.write(`${text}\n`);
}

function writeErrorReal(text: string) {
  process.stderr.write(`${text}\n`);
}

/**
 * Saying something to whoever ran the app: lines go to the console when there
 * is one (asked once, late), and otherwise are collected and shown together by
 * `showMessage` when `finish` is called; `showMessage` does nothing by default
 */
export function createReport(options: ReportOptions = {}) {
  const writeOut = options.writeOut ?? writeOutReal;
  const writeError = options.writeError ?? writeErrorReal;
  const showMessage = options.showMessage ?? (() => undefined);
  const askConsole = options.isConsoleAttached ?? hasConsole;
  const lines: string[] = [];
  let isConsole: boolean | undefined = undefined;
  function isAttached() {
    isConsole ??= askConsole();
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
      const hasLines = lines.length > 0;
      const shouldShow = !isAttached() && hasLines;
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
