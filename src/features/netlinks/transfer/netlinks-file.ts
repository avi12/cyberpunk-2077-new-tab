import { categoryOf } from "@/features/netlinks/categories/categories";
import { parseSnapshot } from "@/features/settings/settings-file";
import type { Bookmark } from "@/lib/storage/schema";
import { allSettings, settings } from "@/lib/storage/settings.svelte";
import { z } from "@/lib/validation/zod";

// The grid apart from the full settings file, which also carries a reader's name, location, theme
// and wallpaper - nothing to hand over, or to accept, along with someone's links
const NETLINK_KEYS = ["bookmarks", "categoryOrder", "customCategories", "collapsedCategories"] as const;

export const INVALID_NETLINKS_FILE = "Invalid netlinks file";

export enum ImportMode {
  MERGE = "merge",
  REPLACE = "replace"
}

type NetlinkKey = (typeof NETLINK_KEYS)[number];

// Every key optional, so a file written before one of them existed still imports
type Netlinks = Partial<{ [Key in NetlinkKey]: (typeof settings)[Key]["current"] }>;

// Annotated because `Object.fromEntries` widens its keys to `string` and loses the shape
const netlinksSchema: z.ZodType<Netlinks> = z.object(
  Object.fromEntries(NETLINK_KEYS.map(key => [key, allSettings[key].schema.optional()]))
);

export function netlinksSnapshot() {
  // The same check the import runs, so what this page writes is what it will take back.
  return netlinksSchema.parse(Object.fromEntries(NETLINK_KEYS.map(key => [key, allSettings[key].current])));
}

export function readNetlinksFile(json: string) {
  return parseSnapshot({
    json,
    schema: netlinksSchema,
    invalidMessage: INVALID_NETLINKS_FILE
  });
}

// Duplicates are decided by address, never by title - a title is a label each reader chose
function comparableUrl(url: string) {
  return url
    .replace(/^https?:\/\//u, "")
    .replace(/\/+$/u, "")
    .toLowerCase();
}

function withFreeId({ bookmark, taken }: { bookmark: Bookmark; taken: Set<string> }) {
  if (!taken.has(bookmark.id)) {
    return bookmark;
  }

  return {
    ...bookmark,
    id: `${Temporal.Now.instant().epochMilliseconds}-${bookmark.id}`
  };
}

function mergeBookmarks({ existing, arriving }: { existing: Bookmark[]; arriving: Bookmark[] }) {
  const takenUrls = new Set(existing.map(bookmark => comparableUrl(bookmark.url)));
  const takenIds = new Set(existing.map(bookmark => bookmark.id));
  const added: Bookmark[] = [];

  for (const bookmark of arriving) {
    const url = comparableUrl(bookmark.url);
    if (takenUrls.has(url)) {
      continue;
    }

    takenUrls.add(url);
    const landing = withFreeId({
      bookmark,
      taken: takenIds
    });
    takenIds.add(landing.id);
    added.push(landing);
  }

  return [...existing, ...added];
}

function mergeNames({ existing, arriving }: { existing: string[]; arriving: string[] }) {
  return [...existing, ...arriving.filter(name => !existing.includes(name))];
}

// The file is fully validated before any setting moves, so a bad key never leaves a half import
export async function importNetlinks({ json, mode }: { json: string; mode: ImportMode }) {
  const arriving = readNetlinksFile(json);
  if (mode === ImportMode.REPLACE) {
    await Promise.all(
      NETLINK_KEYS.filter(key => arriving[key] !== undefined).map(key => allSettings[key].set(arriving[key]))
    );

    return;
  }

  const merged = mergeBookmarks({
    existing: settings.bookmarks.current,
    arriving: arriving.bookmarks ?? []
  });
  const sections = mergeNames({
    existing: settings.categoryOrder.current,
    // A link filed under a section the file never listed still needs that section to exist.
    arriving: mergeNames({
      existing: arriving.categoryOrder ?? [],
      arriving: merged.map(categoryOf)
    })
  });

  await Promise.all([
    settings.bookmarks.set(merged),
    settings.categoryOrder.set(sections),
    settings.customCategories.set(
      mergeNames({
        existing: settings.customCategories.current,
        arriving: arriving.customCategories ?? []
      })
    )
  ]);
}
