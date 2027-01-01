import { z } from "@/lib/validation/zod";

/**
 * Uploads live in IndexedDB: a background runs to tens of megabytes, which `storage.local` is not
 * sized for. The setting pointing at one holds a `cached:` sentinel instead of a URL.
 *
 * A slot's id is its record key, so it is a persisted contract - `background-media` is the original
 * extension's id, which keeps existing uploads alive.
 */

const DB_NAME = "terminal-startpage";
const DB_VERSION = 1;
const STORE_NAME = "media";

export enum MediaSlot {
  BACKGROUND = "background-media"
}

export const CACHED_MEDIA_PREFIX = "cached:";

/** Only the blob and the slot are required: the store is the original extension's, and older records lack the rest. */
const mediaRecordSchema = z.object({
  id: z.enum(MediaSlot),
  blob: z.instanceof(Blob),
  type: z.string().optional(),
  name: z.string().optional(),
  timestamp: z.number().optional()
});

type MediaRecord = z.infer<typeof mediaRecordSchema>;

let openedDatabase: IDBDatabase | null = null;

async function resultOf<TResult>(request: IDBRequest<TResult>) {
  return new Promise<TResult>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function getDatabase() {
  if (!openedDatabase) {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE_NAME, { keyPath: "id" });
    openedDatabase = await resultOf(request);
  }

  return openedDatabase;
}

/**
 * Settled by the transaction, not the request: a full disk can accept the request and still roll it back
 * at commit. A failed request aborts its transaction, so `abort` covers both.
 */
async function runRequest<TResult>({
  mode,
  run
}: {
  mode: IDBTransactionMode;
  run: (store: IDBObjectStore) => IDBRequest<TResult>;
}) {
  const database = await getDatabase();
  const transaction = database.transaction([STORE_NAME], mode);
  const request = run(transaction.objectStore(STORE_NAME));

  return new Promise<TResult>((resolve, reject) => {
    transaction.oncomplete = () => resolve(request.result);
    transaction.onabort = () => reject(transaction.error);
  });
}

export async function saveMedia({
  slot,
  blob,
  type,
  name
}: {
  slot: MediaSlot;
  blob: Blob;
  type: string;
  name?: string;
}) {
  const record: MediaRecord = {
    id: slot,
    blob,
    type,
    name,
    timestamp: Temporal.Now.instant().epochMilliseconds
  };
  await runRequest({
    mode: "readwrite",
    run: store => store.put(record)
  });
}

export async function loadMedia(slot: MediaSlot) {
  const parsed = mediaRecordSchema.safeParse(
    await runRequest<unknown>({
      mode: "readonly",
      run: store => store.get(slot)
    })
  );
  if (!parsed.success) {
    return null;
  }

  // An older record can carry a typeless blob; the type it was saved under is the one to hand back.
  const { blob, type } = parsed.data;

  return { blob: !blob.type && type ? new Blob([blob], { type }) : blob };
}

export async function clearMedia(slot: MediaSlot) {
  await runRequest({
    mode: "readwrite",
    run: store => store.delete(slot)
  });
}
