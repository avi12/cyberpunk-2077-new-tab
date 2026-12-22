import assert from "node:assert/strict";
import { describe, mock, test } from "node:test";

import { readInstallId, sendActivePing, startActivePings } from "#src/app/active-users.ts";

const STORED_ID = "3f2b8c1e-9a4d-4e7b-8c6a-1d2e3f4a5b6c";
const UUID_V4_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const FIRST_PING_MILLISECONDS = 60_000;
const INTERVAL_MILLISECONDS = 21_600_000;

function createFakeRegistry(initial?: string) {
  const values = new Map<string, string>();
  const registry = {
    values,
    readValue: (key: string, name: string) => values.get(`${key}|${name}`),
    setValue(key: string, name: string, value: string) {
      values.set(`${key}|${name}`, value);
    }
  };
  if (initial !== undefined) {
    registry.setValue(String.raw`Software\avi12\Cyber Journeys`, "InstallId", initial);
  }

  return registry;
}

describe("active users", () => {
  test("a stored ID is kept", () => {
    const registry = createFakeRegistry(STORED_ID);
    assert.equal(readInstallId(registry), STORED_ID);
  });

  test("a missing or malformed ID is replaced by a new v4 UUID that is then kept", () => {
    const registry = createFakeRegistry("not-a-uuid");
    const id = readInstallId(registry);
    assert.match(id, UUID_V4_PATTERN);
    assert.equal(readInstallId(registry), id);
  });

  test("the ping posts only the ID and swallows a failure", async () => {
    const calls: {
      url: string;
      body: string;
    }[] = [];
    await sendActivePing({
      id: STORED_ID,
      send(url, init) {
        calls.push({
          url: String(url),
          body: String(init?.body)
        });
        return Promise.reject(new Error("offline"));
      }
    });
    assert.deepEqual(calls, [
      {
        url: "https://avi12.com/api/cyber-journeys-active",
        body: `{"id":"${STORED_ID}"}`
      }
    ]);
  });

  test("a build that does not report schedules nothing", () => {
    assert.equal(startActivePings({ isReporting: false }), undefined);
  });

  test("a reporting build pings a minute after start, then every six hours", () => {
    mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
    let count = 0;
    const stop = startActivePings({
      isReporting: true,
      readId: () => STORED_ID,
      send() {
        count++;
        return Promise.resolve(new Response());
      }
    });
    mock.timers.tick(FIRST_PING_MILLISECONDS);
    assert.equal(count, 1);
    mock.timers.tick(INTERVAL_MILLISECONDS);
    assert.equal(count, 2);
    stop?.();
    mock.timers.tick(INTERVAL_MILLISECONDS);
    assert.equal(count, 2);
    mock.timers.reset();
  });
});
