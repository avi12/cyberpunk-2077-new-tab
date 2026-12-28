const METADATA_TOKEN_URL = "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token";
const STORAGE_API = "https://storage.googleapis.com/storage/v1";
const UPLOAD_API = "https://storage.googleapis.com/upload/storage/v1";
const GENERATION_HEADER = "x-goog-generation";
const STATUS_OK = 200;
const NOT_FOUND = 404;
const PRECONDITION_FAILED = 412;
const TOO_MANY_REQUESTS = 429;
const FIRST_SERVER_ERROR = 500;
const ABSENT_GENERATION = "0";
const MAX_ATTEMPTS = 10;
const BASE_BACKOFF_MS = 100;
const MAX_BACKOFF_MS = 4000;
const TOKEN_EARLY_REFRESH_MS = 60_000;
const MS_PER_SECOND = 1000;
const READ_CACHE_MS = 30_000;

// The server image has no dependencies, so the stored JSON is read by hand rather than through zod
function countOf(body: unknown) {
  const count = typeof body === "object" && body !== null && "count" in body ? body.count : 0;
  const isCount = typeof count === "number" && Number.isSafeInteger(count) && count >= 0;
  return isCount ? count : 0;
}

function sleep(milliseconds: number) {
  return new Promise(resolve => setTimeout(resolve, milliseconds));
}

function backoff(attempt: number) {
  const ceiling = Math.min(BASE_BACKOFF_MS * 2 ** attempt, MAX_BACKOFF_MS);
  return Math.random() * ceiling;
}

function isRetryable(status: number) {
  return status === PRECONDITION_FAILED || status === TOO_MANY_REQUESTS || status >= FIRST_SERVER_ERROR;
}

function createTokenSource(fetch: typeof globalThis.fetch) {
  let cached: {
    token: string;
    expiresAt: number;
  } | null = null;
  return async () => {
    const isFresh = cached !== null && Date.now() < cached.expiresAt;
    if (isFresh && cached) {
      return cached.token;
    }

    const response = await fetch(METADATA_TOKEN_URL, {
      headers: {
        "Metadata-Flavor": "Google"
      }
    });
    if (!response.ok) {
      throw new Error(`Metadata token request failed: ${response.status}`);
    }

    const body: unknown = await response.json();
    const isObject = typeof body === "object" && body !== null;
    const token = isObject && "access_token" in body ? body.access_token : null;
    const lifetime = isObject && "expires_in" in body ? body.expires_in : 0;
    const isTokenMissing = typeof token !== "string" || typeof lifetime !== "number";
    if (isTokenMissing) {
      throw new Error("Metadata token response has no access_token");
    }

    cached = {
      token,
      expiresAt: Date.now() + lifetime * MS_PER_SECOND - TOKEN_EARLY_REFRESH_MS
    };
    return token;
  };
}

/**
 * A count kept as one JSON object (`{"count":N}`) in a writable Cloud Storage
 * bucket, through the JSON API with the Cloud Run metadata-server token.
 * Every write carries `ifGenerationMatch`, so two instances that read the same
 * generation cannot both win: the loser gets 412, re-reads and retries.
 * Increments inside one instance are batched into a single write; the server
 * never waits on `increment`, and `flush` writes what is pending at shutdown
 */
export function createStorageCounter({
  bucket,
  object,
  fetch = globalThis.fetch
}: {
  bucket: string;
  object: string;
  /** Replaced only by tests, with a fake Cloud Storage and metadata server */
  fetch?: typeof globalThis.fetch;
}) {
  const getToken = createTokenSource(fetch);
  const objectUrl = `${STORAGE_API}/b/${encodeURIComponent(bucket)}/o/${encodeURIComponent(object)}`;
  let pending = 0;
  let flushing: Promise<void> | null = null;
  let readCache: {
    count: number;
    expiresAt: number;
  } | null = null;

  async function readStored() {
    const response = await fetch(`${objectUrl}?alt=media`, {
      headers: {
        Authorization: `Bearer ${await getToken()}`
      }
    });
    if (response.status === NOT_FOUND) {
      return {
        count: 0,
        generation: ABSENT_GENERATION
      };
    }

    if (!response.ok) {
      throw new Error(`Counter read failed: ${response.status}`);
    }

    const generation = response.headers.get(GENERATION_HEADER);
    if (generation === null) {
      throw new Error("Counter read has no generation");
    }

    return {
      count: countOf(await response.json()),
      generation
    };
  }

  async function addOnce(amount: number) {
    const stored = await readStored();
    const count = stored.count + amount;
    const query = new URLSearchParams({
      uploadType: "media",
      name: object,
      ifGenerationMatch: stored.generation
    });
    const response = await fetch(`${UPLOAD_API}/b/${encodeURIComponent(bucket)}/o?${query}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${await getToken()}`,
        "Content-Type": "application/json",
        "Cache-Control": "no-store"
      },
      body: JSON.stringify({ count })
    });
    if (response.status === STATUS_OK) {
      readCache = null;
    }

    return response.status;
  }

  async function add(amount: number) {
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      const status = await addOnce(amount);
      if (status === STATUS_OK) {
        return;
      }

      if (!isRetryable(status)) {
        throw new Error(`Counter write failed: ${status}`);
      }

      await sleep(backoff(attempt));
    }
    throw new Error(`Counter write still contended after ${MAX_ATTEMPTS} attempts`);
  }

  // Clears `flushing` in the same tick the loop sees nothing pending, so an
  // increment never joins a drain that has already finished
  async function drain() {
    try {
      while (pending > 0) {
        const amount = pending;
        pending = 0;
        try {
          await add(amount);
        } catch (error) {
          // Kept for the next write: dropping it would lose those downloads
          pending += amount;
          throw error;
        }
      }
    } finally {
      flushing = null;
    }
  }

  function flush() {
    const isDrainNeeded = flushing === null && pending > 0;
    if (isDrainNeeded) {
      flushing = drain();
    }

    return flushing ?? Promise.resolve();
  }

  return {
    increment() {
      pending++;
      return flush();
    },
    async read() {
      const isCached = readCache !== null && Date.now() < readCache.expiresAt;
      if (isCached && readCache) {
        return readCache.count;
      }

      const { count } = await readStored();
      readCache = {
        count,
        expiresAt: Date.now() + READ_CACHE_MS
      };
      return count;
    },
    flush
  };
}
