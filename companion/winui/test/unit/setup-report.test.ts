import assert from "node:assert/strict";
import { test } from "node:test";

import { createReport, isDescriptorReachable } from "#src/setup/report.ts";

function setup(isConsoleAttached: boolean) {
  const out: string[] = [];
  const errors: string[] = [];
  const messages: {
    title: string;
    text: string;
    kind: string;
  }[] = [];
  let asked = 0;
  const report = createReport({
    isConsoleAttached() {
      asked += 1;
      return isConsoleAttached;
    },
    writeOut: text => out.push(text),
    writeError: text => errors.push(text),
    showMessage: message => messages.push(message)
  });
  return {
    report,
    out,
    errors,
    messages,
    asked: () => asked
  };
}

test("report with a console writes each line at once and shows no message", () => {
  const { report, out, messages, asked } = setup(true);
  report.line("a");
  report.line("b");
  report.finish("title");
  assert.deepEqual(out, ["a", "b"]);
  assert.deepEqual(messages, []);
  assert.equal(asked(), 1);
});

test("report with no console shows the lines together on finish, once", () => {
  const { report, out, messages } = setup(false);
  report.line("a");
  report.line("b");
  report.finish("title");
  report.finish("title");
  assert.deepEqual(out, []);
  assert.deepEqual(messages, [
    {
      title: "title",
      text: "a\nb",
      kind: "information"
    }
  ]);
});

test("report failure goes to stderr with a console and to a message without", () => {
  const withConsole = setup(true);
  withConsole.report.failure({
    title: "t",
    message: "bad"
  });
  assert.deepEqual(withConsole.errors, ["bad"]);
  const without = setup(false);
  without.report.failure({
    title: "t",
    message: "bad"
  });
  assert.deepEqual(without.messages, [
    {
      title: "t",
      text: "bad",
      kind: "error"
    }
  ]);
});

test("report does nothing visible by default with no console", () => {
  const report = createReport({ isConsoleAttached: () => false });
  report.line("a");
  assert.doesNotThrow(() => {
    report.finish("t");
    report.failure({
      title: "t",
      message: "m"
    });
  });
});

test("an output is reachable when it is a terminal, a file or a pipe, and not when nothing was handed over", () => {
  for (const { isTerminal = false, isFile = false, isPipe = false, isReachable } of [
    {
      isTerminal: true,
      isReachable: true
    },
    {
      isFile: true,
      isReachable: true
    },
    {
      isPipe: true,
      isReachable: true
    },
    { isReachable: false }
  ]) {
    assert.equal(
      isDescriptorReachable({
        isTerminal,
        kindOf: () => ({
          isFile,
          isPipe
        })
      }),
      isReachable
    );
  }

  for (const isTerminal of [true, false]) {
    assert.equal(
      isDescriptorReachable({
        isTerminal,
        kindOf: () => undefined
      }),
      isTerminal
    );
  }
});
