import assert from "node:assert/strict";
import { test } from "node:test";

import { until } from "#test/until.ts";

import { START_MILLISECONDS, startPicker } from "./support/harness.ts";

test("the picker's list of profiles has no accessibility findings", async context => {
  const picker = await startPicker();
  context.after(picker.stop);
  const findings = await until({
    describe: "the audit report",
    probe: picker.audit,
    timeoutMilliseconds: START_MILLISECONDS
  });
  assert.deepEqual(findings, []);
});
