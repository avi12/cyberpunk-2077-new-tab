import { plainCopy } from "@/lib/plain";
import { z } from "@/lib/validation/zod";
import { createGuard } from "@/shared/guard";

import type { StorageItem } from "./items";

/**
 * One stored value as live state. Storage is the truth and every open tab edits it, so a change event
 * only says this copy may be stale and the value is pulled again. The event's own payload is never
 * taken: this page hears its own writes too, and the echo of one keystroke would land over the next.
 *
 * Storage is parsed like an imported file: older builds wrote looser shapes, and their values outlive them.
 */
export class Setting<TValue> {
  readonly #item: StorageItem<TValue>;
  readonly schema: z.ZodType<TValue>;
  readonly #normalize: (stored: TValue) => TValue;
  #value: TValue;

  #pendingWriteCount = 0;

  /** Moves with every local write and every pull, so a pull that was overtaken can tell. */
  #revision = 0;

  constructor({
    item,
    schema,
    normalize = stored => stored
  }: {
    item: StorageItem<TValue>;
    schema: z.ZodType<TValue>;
    normalize?: (stored: TValue) => TValue;
  }) {
    this.#item = item;
    this.schema = schema;
    this.#normalize = normalize;
    this.#value = $state(item.fallback);
  }

  get current() {
    return this.#value;
  }

  set current(value: TValue) {
    void this.set(value);
  }

  /**
   * The copy is for memory, not the write (`definePlainItem` guards that): a caller usually hands back
   * something derived from `current`, and holding their proxy would let them change it underneath.
   */
  async set(value: TValue) {
    const stored = plainCopy(value);
    this.#value = stored;
    this.#revision += 1;
    this.#pendingWriteCount += 1;

    try {
      await this.#item.setValue(stored);
    } finally {
      this.#pendingWriteCount -= 1;
    }

    await this.#pull();
  }

  /** Subscribes before reading, so a change that lands in between is not missed. */
  async load() {
    this.#item.watch(() => {
      void this.#pull();
    });
    await this.#pull();
  }

  /** While a write is on its way the local value is the newer one, and `set` pulls once it has landed. */
  async #pull() {
    if (this.#pendingWriteCount > 0) {
      return;
    }

    this.#revision += 1;
    const revision = this.#revision;
    const value = this.#read(await this.#item.getValue());
    const isOvertaken = revision !== this.#revision;
    if (isOvertaken) {
      return;
    }

    this.#adopt(value);
  }

  /**
   * An equal value keeps its identity, so nothing that reads it runs again. Both sides go through the
   * schema because it fixes the key order, which Chromium's storage does not keep.
   */
  #adopt(value: TValue) {
    const isUnchanged = JSON.stringify(value) === JSON.stringify(this.#read(plainCopy(this.#value)));
    if (isUnchanged) {
      return;
    }

    this.#value = value;
  }

  /** The repair is not written back, so a shape this build cannot read is kept for a later one that can. */
  #read(stored: unknown) {
    const parsed = this.schema.safeParse(stored);

    return this.#normalize(parsed.success ? parsed.data : this.#repaired(stored));
  }

  /**
   * Drops only the unreadable entries of a list: one `javascript:` bookmark saved before urls were
   * pinned would otherwise take every other bookmark down with it.
   */
  #repaired(stored: unknown) {
    const parsedList = z.array(z.unknown()).safeParse(stored);
    if (!parsedList.success) {
      return this.#item.fallback;
    }

    const isReadable = createGuard(this.schema);
    const parsedKept = this.schema.safeParse(parsedList.data.filter(entry => isReadable([entry])));

    return parsedKept.success ? parsedKept.data : this.#item.fallback;
  }
}
