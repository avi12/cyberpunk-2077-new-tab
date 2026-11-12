const MessageKind = {
  INFORMATION: "information",
  ERROR: "error"
} as const;
export type MessageKind = (typeof MessageKind)[keyof typeof MessageKind];

export interface ReportOptions {
  isConsoleAttached?: () => boolean;
  writeOut?: (text: string) => void;
  writeError?: (text: string) => void;
  showMessage?: (message: {
    title: string;
    text: string;
    kind: MessageKind;
  }) => void;
}

function hasConsole() {
  return process.stdout.isTTY === true || process.stderr.isTTY === true;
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
    failure({ title, message }: {
      title: string;
      message: string;
    }) {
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
