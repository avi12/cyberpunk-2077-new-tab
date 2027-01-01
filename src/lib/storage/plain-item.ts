import type { StorageItemKey } from "wxt/utils/storage";

import { storage } from "#imports";
import { plainCopy } from "@/lib/plain";

/**
 * Firefox's structured clone refuses a Proxy, so a value read out of Svelte `$state` and written
 * straight back threw silently (see `plainCopy`). Every item is defined through here, so no call site
 * has to remember the copy.
 *
 * The one exception is `sliced-backup.ts`, which writes its slices and their record through
 * `storage.setItems` - but it builds both itself, so there is no proxy to strip.
 */
export function definePlainItem<TValue>({ key, fallback }: { key: StorageItemKey; fallback: TValue }) {
  const item = storage.defineItem<TValue>(key, { fallback });

  return {
    ...item,
    setValue: (value: TValue) => item.setValue(plainCopy(value))
  };
}
