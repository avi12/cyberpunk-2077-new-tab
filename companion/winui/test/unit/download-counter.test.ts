import assert from "node:assert/strict";
import { test } from "node:test";

import { createStorageCounter } from "#infra/gcp/server/download-counter.ts";

const BUCKET = "counters";
const OBJECT = "downloads.json";
const DOWNLOADS_PER_INSTANCE = 15;
const INSTANCE_COUNT = 2;
const STATUS_NOT_FOUND = 404;
const STATUS_PRECONDITION_FAILED = 412;
const TOKEN_LIFETIME_SECONDS = 3600;
// The metadata server's own field names
const METADATA_FIELD = {
  TOKEN: "access_token",
  LIFETIME: "expires_in"
} as const;

function urlOf(input: Parameters<typeof fetch>[0]) {
  if (input instanceof Request) {
    return new URL(input.url);
  }

  return new URL(String(input));
}

// Cloud Storage's JSON API as far as the counter uses it: a read returns the generation, a write with a stale
// ifGenerationMatch answers 412
function createFakeStorage() {
  const state = {
    body: "",
    generation: 0,
    conflicts: 0
  };
  // The signature is fetch's, which the counter calls positionally
  async function fakeFetch(...args: Parameters<typeof fetch>) {
    const [input, init] = args;
    const url = urlOf(input);
    await new Promise(resolve => setImmediate(resolve));
    const isMetadata = url.hostname === "metadata.google.internal";
    if (isMetadata) {
      return Response.json({
        [METADATA_FIELD.TOKEN]: "token",
        [METADATA_FIELD.LIFETIME]: TOKEN_LIFETIME_SECONDS
      });
    }

    const isWrite = url.pathname.startsWith("/upload/");
    if (!isWrite) {
      const isAbsent = state.generation === 0;
      return isAbsent
        ? new Response(null, { status: STATUS_NOT_FOUND })
        : new Response(state.body, {
            headers: {
              "x-goog-generation": String(state.generation)
            }
          });
    }

    const isCurrent = url.searchParams.get("ifGenerationMatch") === String(state.generation);
    if (!isCurrent) {
      state.conflicts++;
      return new Response(null, { status: STATUS_PRECONDITION_FAILED });
    }

    state.body = String(init?.body);
    state.generation++;
    return new Response("{}");
  }
  return {
    state,
    fetch: fakeFetch
  };
}

test("two instances counting at once lose no download", async () => {
  const storage = createFakeStorage();
  const instances = Array.from({ length: INSTANCE_COUNT }, () =>
    createStorageCounter({
      bucket: BUCKET,
      object: OBJECT,
      fetch: storage.fetch
    })
  );
  const downloads = instances.flatMap(counter =>
    Array.from({ length: DOWNLOADS_PER_INSTANCE }, () => counter.increment())
  );
  await Promise.all(downloads);
  const total = DOWNLOADS_PER_INSTANCE * INSTANCE_COUNT;
  assert.deepEqual(JSON.parse(storage.state.body), { count: total });
  const reader = createStorageCounter({
    bucket: BUCKET,
    object: OBJECT,
    fetch: storage.fetch
  });
  assert.equal(await reader.read(), total);
  assert.ok(storage.state.conflicts > 0, "the instances never raced, so the test proved nothing");
});

test("an absent object counts as zero", async () => {
  const storage = createFakeStorage();
  const counter = createStorageCounter({
    bucket: BUCKET,
    object: OBJECT,
    fetch: storage.fetch
  });
  assert.equal(await counter.read(), 0);
});
