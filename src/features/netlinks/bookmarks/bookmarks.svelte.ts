import { categoryOf } from "@/features/netlinks/categories/categories";
import { pickCategory } from "@/features/netlinks/icons/auto";
import type { SortableMove } from "@/lib/drag/sortable.svelte";
import { withViewTransition } from "@/lib/effects/view-transition";
import type { Bookmark } from "@/lib/storage/schema";
import { settings } from "@/lib/storage/settings.svelte";

const byCategory = $derived(Map.groupBy(settings.bookmarks.current, categoryOf));

export function bookmarksIn(category: string) {
  return byCategory.get(category) ?? [];
}

/**
 * A link can name a section the stored order never listed, and would otherwise never be drawn. Those
 * are sorted by name, since `byCategory` follows the links and would reshuffle them on every drop.
 */
const categories = $derived([...new Set([...settings.categoryOrder.current, ...[...byCategory.keys()].toSorted()])]);

export function allCategories() {
  return categories;
}

function betterFittingCategory(bookmark: Bookmark) {
  const category = pickCategory(bookmark);
  const isFiledElsewhere = category !== undefined && categories.includes(category) && category !== categoryOf(bookmark);

  return isFiledElsewhere ? category : null;
}

export function misfiledBookmarks() {
  return settings.bookmarks.current.filter(betterFittingCategory);
}

export function sortIntoCategories() {
  void withViewTransition(() => {
    settings.bookmarks.current = settings.bookmarks.current.map(bookmark => {
      const category = betterFittingCategory(bookmark);

      return category
        ? {
            ...bookmark,
            category
          }
        : bookmark;
    });
  });
}

function replaceCategoryBookmarks({
  category,
  bookmarks,
  from = settings.bookmarks.current
}: {
  category: string;
  bookmarks: Bookmark[];
  from?: Bookmark[];
}) {
  settings.bookmarks.current = [...from.filter(bookmark => categoryOf(bookmark) !== category), ...bookmarks];
}

export function moveBookmark(move: SortableMove) {
  const moved = settings.bookmarks.current.find(bookmark => bookmark.id === move.id);
  if (!moved) {
    return;
  }

  const others = settings.bookmarks.current.filter(bookmark => bookmark.id !== move.id);
  const landing = others.filter(bookmark => categoryOf(bookmark) === move.toKey);
  replaceCategoryBookmarks({
    category: move.toKey,
    bookmarks: landing.toSpliced(move.toIndex, 0, {
      ...moved,
      category: move.toKey
    }),
    from: others
  });
}

/** `ids` were read when the drag began, so a link that joined the section since then is kept at the end. */
export function applyBookmarkOrder({ category, ids }: { category: string; ids: string[] }) {
  const inCategory = bookmarksIn(category);

  replaceCategoryBookmarks({
    category,
    bookmarks: [
      ...ids.flatMap(id => inCategory.find(bookmark => bookmark.id === id) ?? []),
      ...inCategory.filter(bookmark => !ids.includes(bookmark.id))
    ]
  });
}

// Later cards slide up and rows of wrapped titles resize, so every `.view-item` morphs rather than cuts
export function deleteBookmark(id: string) {
  return withViewTransition(() => {
    settings.bookmarks.current = settings.bookmarks.current.filter(bookmark => bookmark.id !== id);
  });
}

export function saveBookmark({ id, draft }: { id: string | undefined; draft: Omit<Bookmark, "id"> }) {
  if (id !== undefined) {
    settings.bookmarks.current = settings.bookmarks.current.map(bookmark =>
      bookmark.id === id
        ? {
            ...bookmark,
            ...draft
          }
        : bookmark
    );

    return;
  }

  settings.bookmarks.current = [
    ...settings.bookmarks.current,
    {
      id: Temporal.Now.instant().epochMilliseconds.toString(),
      ...draft
    }
  ];
}
