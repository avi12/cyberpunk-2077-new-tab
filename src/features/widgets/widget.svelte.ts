import type { WidgetConfig } from "@/lib/storage/schema";

export interface WidgetProps {
  config: WidgetConfig;
  onConfigChange: (patch: WidgetConfig) => void;
}

const DEFAULT_SAVE_DEBOUNCE_MS = 500;
const MANUAL_SAVE_FLASH_MS = 500;

/**
 * `save` wraps the `onConfigChange` prop rather than being it: a prop read at setup time is the
 * value the widget mounted with, and the timer fires long after that.
 */
export function configSaver({
  save,
  delayMs = DEFAULT_SAVE_DEBOUNCE_MS
}: {
  save: (patch: WidgetConfig) => void;
  delayMs?: number;
}) {
  let isSaving = $state(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let queued: WidgetConfig | null = null;

  function flush() {
    if (!queued) {
      return;
    }

    clearTimeout(timer);
    isSaving = false;
    const patch = queued;
    queued = null;
    save(patch);
  }

  /* Leaving the page tears no effect down, so hiding is the last moment a queued edit can be written */
  function flushWhenHidden() {
    if (document.visibilityState === "hidden") {
      flush();
    }
  }

  $effect(() => {
    document.addEventListener("visibilitychange", flushWhenHidden);

    return () => {
      document.removeEventListener("visibilitychange", flushWhenHidden);
      // Svelte hands a teardown the state from before the change that caused it, so a save made right
      // here would write the old list back over the toggle that closed the widget
      queueMicrotask(flush);
    };
  });

  return {
    flush,
    get isSaving() {
      return isSaving;
    },
    queue(patch: WidgetConfig) {
      clearTimeout(timer);
      isSaving = true;
      queued = {
        ...queued,
        ...patch
      };
      timer = setTimeout(flush, delayMs);
    },
    saveNow(patch: WidgetConfig) {
      queued = {
        ...queued,
        ...patch
      };
      flush();
      isSaving = true;
      timer = setTimeout(() => (isSaving = false), MANUAL_SAVE_FLASH_MS);
    }
  };
}

/** Not `padStart`, which would force Latin digits. */
export function counterFormat(digits: number) {
  return new Intl.NumberFormat(undefined, {
    minimumIntegerDigits: digits,
    useGrouping: false
  });
}
