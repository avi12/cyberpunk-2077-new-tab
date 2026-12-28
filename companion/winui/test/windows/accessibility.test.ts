import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

import { startPicker } from "./support/harness.ts";

type Picker = Awaited<ReturnType<typeof startPicker>>;

describe("the picker's accessibility audit", () => {
  let picker: Picker;

  before(async () => {
    picker = await startPicker({
      profiles: [
        {
          directory: "Default",
          name: "Person 1"
        },
        {
          directory: "Profile 1",
          name: "Work"
        }
      ],
      chosen: "Default"
    });
  });

  after(async () => {
    await picker.stop();
  });

  test("the list of profiles has no accessibility findings", async () => {
    const findings = await picker.until({
      describe: "the audit report",
      probe: () => picker.audit(),
      timeoutMilliseconds: picker.startMilliseconds
    });
    assert.deepEqual(findings, []);
  });
});
