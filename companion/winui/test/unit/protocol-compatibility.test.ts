import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  COMPANION_HOST_NAME,
  CompanionAnswerField,
  CompanionRequest,
  CompanionRequestField,
  CompanionRequestKind
} from "#src/core/shared.ts";

// The app and the extension update on their own, so either may meet an older copy of the other. What has shipped is
// written out here: adding to the protocol passes, renaming or removing a name fails

const SHIPPED = [
  {
    name: "record families",
    current: CompanionRequest,
    shipped: {
      JOURNEYS: "journeys",
      TIPS: "tips"
    }
  },
  {
    name: "requests",
    current: CompanionRequestKind,
    shipped: {
      JOURNEYS: "journeys",
      TIPS: "tips",
      VERSION: "version",
      WATCH: "watch"
    }
  },
  {
    name: "request fields",
    current: CompanionRequestField,
    shipped: {
      KIND: "kind",
      PROFILE: "profile"
    }
  },
  {
    name: "answer fields",
    current: CompanionAnswerField,
    shipped: {
      OK: "ok",
      ERROR: "error",
      VERSION: "version",
      IS_LICENSED: "isLicensed",
      IS_RUNNING: "isRunning",
      HAS_EDGE_DATA: "hasEdgeData",
      WATCHING: "watching",
      CHANGED: "changed",
      STARTED: "started"
    }
  }
];

describe("an installed copy of the other side still understands this one", () => {
  test("the host name", () => {
    assert.equal(COMPANION_HOST_NAME, "com.avi12.cyber_journeys");
  });

  for (const { name, current, shipped } of SHIPPED) {
    test(name, () => {
      assert.deepEqual(
        {
          ...current,
          ...shipped
        },
        current
      );
    });
  }
});
