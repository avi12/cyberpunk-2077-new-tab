import { pickIcon } from "@/features/netlinks/icons/auto";
import { MessageType, sendMessage } from "@/lib/messaging";
import { SEEDED_CATEGORY } from "@/lib/storage/defaults";
import { bookmarksSeededItem } from "@/lib/storage/items";
import type { Bookmark } from "@/lib/storage/schema";
import { settings } from "@/lib/storage/settings.svelte";
import { openableUrlSchema } from "@/lib/url";
import { z } from "@/lib/validation/zod";
import { createGuard } from "@/shared/guard";

import { hostOf } from "./link";

// Top sites include `chrome://` pages and pinned search shortcuts. Each entry is checked on its own,
// so one bad entry never costs the whole one-time seed
const isSeedableSite = createGuard(
  z.object({
    title: z.string(),
    url: openableUrlSchema
  })
);

/** Null when the background gave no answer, which is not the same as having no sites. */
async function readTopSites() {
  const sites = await sendMessage(MessageType.GET_TOP_SITES, undefined).catch(() => null);

  return (
    sites?.filter(isSeedableSite).map((site, i) => {
      const title = site.title.trim() || hostOf(site.url);
      const bookmark: Bookmark = {
        id: `top-${i}`,
        title,
        url: site.url,
        category: SEEDED_CATEGORY,
        icon: pickIcon({
          url: site.url,
          title,
          category: SEEDED_CATEGORY
        })
      };

      return bookmark;
    }) ?? null
  );
}

/** Asked again after the answer, since a link may have been saved while it was on its way. */
function fillEmptyGrid(bookmarks: Bookmark[]) {
  const isFillable = bookmarks.length > 0 && settings.bookmarks.current.length === 0;
  if (isFillable) {
    settings.bookmarks.current = bookmarks;
  }
}

// The automatic seed runs only once, so an emptied grid offers this to fill itself again
export async function importTopSites() {
  fillEmptyGrid((await readTopSites()) ?? []);
}

export async function seedBookmarksFromTopSites() {
  if (await bookmarksSeededItem.getValue()) {
    return;
  }

  const bookmarks = await readTopSites();
  if (!bookmarks) {
    return;
  }

  fillEmptyGrid(bookmarks);
  await bookmarksSeededItem.setValue(true);
}
