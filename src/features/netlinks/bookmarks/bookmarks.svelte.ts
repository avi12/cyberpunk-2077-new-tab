import { categoryOf } from "@/features/netlinks/categories/categories";
import { pickCategory } from "@/features/netlinks/icons/auto";
import type { SortableMove } from "@/lib/drag/sortable.svelte";
import { withViewTransition } from "@/lib/effects/view-transition";
import type { Bookmark } from "@/lib/storage/schema";
import { settings } from "@/lib/storage/settings.svelte";

const byCategory = $derived.by(() => {
  const groups: Record<string, Bookmark[]> = {};
  for (const bookmark of settings.bookmarks.current) {
    const key = categoryOf(bookmark);
    groups[key] ??= [];
    groups[key].push(bookmark);
  }

  return groups;
});

export function bookmarksIn(category: string) {
  return byCategory[category] ?? [];
}

function betterFittingCategory(bookmark: Bookmark) {
  const category = pickCategory({
    url: bookmark.url,
    title: bookmark.title
  });
  const isFiledElsewhere =
    category !== null && settings.categoryOrder.current.includes(category) && category !== categoryOf(bookmark);
  if (!isFiledElsewhere) {
    return null;
  }

  return category;
}

export function misfiledBookmarks() {
  return settings.bookmarks.current.filter(bookmark => betterFittingCategory(bookmark) !== null);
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

function replaceCategoryBookmarks({ category, bookmarks }: { category: string; bookmarks: Bookmark[] }) {
  settings.bookmarks.current = [
    ...settings.bookmarks.current.filter(bookmark => categoryOf(bookmark) !== category),
    ...bookmarks
  ];
}

export function moveBookmark(move: SortableMove) {
  const moved = settings.bookmarks.current.find(bookmark => bookmark.id === move.id);
  if (!moved) {
    return;
  }

  const landing = bookmarksIn(move.toKey);
  settings.bookmarks.current = settings.bookmarks.current.filter(bookmark => bookmark.id !== move.id);
  replaceCategoryBookmarks({
    category: move.toKey,
    bookmarks: [
      ...landing.slice(0, move.toIndex),
      {
        ...moved,
        category: move.toKey
      },
      ...landing.slice(move.toIndex)
    ]
  });
}

export function applyBookmarkOrder({ category, ids }: { category: string; ids: string[] }) {
  const inCategory = bookmarksIn(category);

  replaceCategoryBookmarks({
    category,
    bookmarks: ids.map(id => inCategory.find(bookmark => bookmark.id === id)).filter(bookmark => bookmark !== undefined)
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
