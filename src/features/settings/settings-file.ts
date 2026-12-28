import { DEFAULT_BACKGROUND } from "@/lib/storage/defaults";
import { CACHED_MEDIA_PREFIX } from "@/lib/storage/media-store";
import { BackgroundMediaType } from "@/lib/storage/schema";
import { allSettings, settings } from "@/lib/storage/settings.svelte";
import { z } from "@/lib/validation/zod";

// Export and import both walk `allSettings` rather than listing keys, so a new setting needs no
// second edit here.

export const INVALID_SETTINGS_FILE = "Invalid settings file";

/** Every key is optional, so older files still import and newer ones lose only unknown keys. */
const snapshotSchema = z.object(
  Object.fromEntries(Object.entries(allSettings).map(([key, setting]) => [key, setting.schema.optional()]))
);

export function settingsSnapshot() {
  const snapshot: Record<string, unknown> = {};
  for (const [key, setting] of Object.entries(allSettings)) {
    snapshot[key] = setting.current;
  }

  const isCachedBackground = settings.background.current.startsWith(CACHED_MEDIA_PREFIX);
  if (isCachedBackground) {
    snapshot.background = DEFAULT_BACKGROUND;
    snapshot.backgroundMediaType = BackgroundMediaType.IMAGE;
  }

  // The same check the import runs, so what this page writes is what it will take back.
  return snapshotSchema.parse(snapshot);
}

/** Throws a message for the panel, naming the first field that does not fit. */
export function parseSnapshot<TSchema extends z.ZodType>({
  json,
  schema,
  invalidMessage
}: {
  json: string;
  schema: TSchema;
  invalidMessage: string;
}) {
  let snapshot: unknown;
  try {
    snapshot = JSON.parse(json);
  } catch {
    throw new Error(invalidMessage);
  }

  const parsed = schema.safeParse(snapshot);
  if (!parsed.success) {
    const path = parsed.error.issues[0]?.path.join(".");
    throw new Error(path ? `${invalidMessage} - ${path} does not look right` : invalidMessage);
  }

  return parsed.data;
}

/**
 * All or nothing: the whole file is validated before any setting moves. Resolves only once every
 * value is stored, because the caller reloads the page and an in-flight write would not survive it.
 */
export async function importSettings(json: string) {
  const snapshot = parseSnapshot({
    json,
    schema: snapshotSchema,
    invalidMessage: INVALID_SETTINGS_FILE
  });
  const pendingWrites = Object.entries(allSettings)
    .filter(([key]) => snapshot[key] !== undefined)
    .map(([key, setting]) => setting.set(snapshot[key]));

  await Promise.all(pendingWrites);
}
