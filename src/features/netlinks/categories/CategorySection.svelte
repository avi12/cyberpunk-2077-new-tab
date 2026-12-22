<script lang="ts">
  import { AnalyticsAction } from "@/lib/analytics/definitions";
  import type { Bookmark } from "@/lib/storage/schema";
  import BookmarkCard from "@/features/netlinks/bookmarks/BookmarkCard.svelte";
  import iconChevronDown from "@/assets/icons/controls/chevron-down.svg?raw";
  import iconChevronRight from "@/assets/icons/controls/chevron-right.svg?raw";
  import iconGrip from "@/assets/icons/controls/grip.svg?raw";
  import iconPlus from "@/assets/icons/edit/plus.svg?raw";
  import type { Snippet } from "svelte";
  import { sortable } from "@/lib/drag/sortable.svelte";
  import type { SortableMove } from "@/lib/drag/sortable.svelte";
  import iconSquarePen from "@/assets/icons/edit/square-pen.svg?raw";
  import iconTrash2 from "@/assets/icons/edit/trash2.svg?raw";

  const {
    category,
    bookmarks,
    isEditing,
    isCollapsed,
    isAddingLink,
    editingBookmarkId,
    linkForm,
    onBookmarkOrderChange,
    onBookmarkMove,
    onToggleCollapse,
    onEditCategory,
    onDeleteCategory,
    onAddBookmark,
    onDeleteBookmark,
    onEditBookmark,
  }: {
    category: string;
    bookmarks: Bookmark[];
    isEditing: boolean;
    isCollapsed: boolean;
    isAddingLink: boolean;
    editingBookmarkId: string | null;
    linkForm: Snippet<[string]>;
    onBookmarkOrderChange: (change: {
      category: string;
      ids: string[];
    }) => void;
    onBookmarkMove: (move: SortableMove) => void;
    onToggleCollapse: (category: string) => void;
    onEditCategory: (category: string) => void;
    onDeleteCategory: (category: string) => void;
    onAddBookmark: (category: string) => void;
    onDeleteBookmark: (id: string) => void;
    onEditBookmark: (bookmark: Bookmark) => void;
  } = $props();

  const EDIT_CATEGORY_LABEL = "Edit category";
  const DELETE_CATEGORY_LABEL = "Delete category";

  const BOOKMARK_GROUP = "bookmarks";

  const ids = $derived(bookmarks.map(bookmark => bookmark.id));
  const isLinkFormOpen =$derived(isAddingLink || ids.includes(editingBookmarkId ?? ""));
</script>

<section class="category view-item">
  <header class="category__header cyber-glass">
    {#if isEditing}
      <span class="category__grip" aria-hidden="true">{@html iconGrip}</span>
    {/if}
    <h3 class="category__heading">
      <button
        class="category__toggle"
        aria-expanded={!isCollapsed}
        data-analytics={AnalyticsAction.CATEGORY_COLLAPSED}
        onclick={() => onToggleCollapse(category)}
        type="button">
        {category}
        {#if isCollapsed}
          {@html iconChevronRight}
        {:else}
          {@html iconChevronDown}
        {/if}
      </button>
    </h3>
    {#if isEditing}
      <div class="category__actions">
        <button
          class="category__action category__action--edit"
          aria-label={EDIT_CATEGORY_LABEL}
          data-analytics={AnalyticsAction.CATEGORY_EDIT_OPENED}
          data-tooltip={EDIT_CATEGORY_LABEL}
          onclick={() => onEditCategory(category)}
          type="button">
          {@html iconSquarePen}
        </button>
        <button
          class="category__action category__action--delete"
          aria-label={DELETE_CATEGORY_LABEL}
          data-analytics={AnalyticsAction.CATEGORY_DELETED}
          data-tooltip={DELETE_CATEGORY_LABEL}
          onclick={() => onDeleteCategory(category)}
          type="button">
          {@html iconTrash2}
        </button>
      </div>
    {/if}
  </header>

  {#if !isCollapsed}
    <ul
      class="netlink-grid"
      {@attach sortable(() => ({
        ids,
        disabled: !isEditing || isLinkFormOpen,
        group: BOOKMARK_GROUP,
        groupKey: category,
        onMove: onBookmarkMove,
        onReorder: ids => onBookmarkOrderChange({
          category,
          ids
        })
      }))}>
      {#each bookmarks as bookmark (bookmark.id)}
        {#if bookmark.id === editingBookmarkId}
          <li data-sortable-id={bookmark.id}>{@render linkForm(category)}</li>
        {:else}
          <BookmarkCard
            {bookmark}
            {isEditing}
            onDelete={onDeleteBookmark}
            onEdit={onEditBookmark} />
        {/if}
      {/each}
      {#if isEditing}
        <li>
          {#if isAddingLink}
            {@render linkForm(category)}
          {:else}
            <button
              class="category__add cyber-glass"
              data-analytics={AnalyticsAction.NETLINK_ADD_OPENED}
              onclick={() => onAddBookmark(category)}
              type="button">
              {@html iconPlus}
              ADD LINK
            </button>
          {/if}
        </li>
      {/if}
    </ul>
  {/if}
</section>

<style>
  .category {
    margin-bottom: 1rem;
  }

  .category__header {
    display: flex;
    gap: 0.5rem;
    align-items: center;
    margin-bottom: 0.5rem;
    padding-block-start: 0.25rem;
    padding-inline: 0.5rem;
  }

  .category__grip {
    color: var(--cp-secondary);

    :global(svg) {
      width: 20px;
      height: 20px;
    }
  }

  .category__heading {
    flex: 1;
    font-weight: inherit;
    font-size: inherit;
  }

  .category__toggle {
    display: flex;
    gap: 0.5rem;
    align-items: center;
    width: 100%;
    padding-bottom: 0.25rem;
    border-bottom: 1px solid var(--cp-secondary);
    color: var(--cp-secondary);
    font-family: var(--cp-mono);
    font-size: 1.125rem;
    line-height: 1.75rem;
    text-align: left;
    text-transform: uppercase;
    transition: color 200ms;

    &:is(:hover, :focus-visible) {
      color: var(--cp-secondary-hi);
    }

    :global(svg) {
      width: 20px;
      height: 20px;
    }
  }

  .category__actions {
    display: flex;
    gap: 0.25rem;
  }

  .category__action {
    /* A bare glyph has no box to light, so focus paints in the ring the page's reset holds transparent */
    &:focus-visible {
      outline-color: currentColor;
    }

    :global(svg) {
      width: 16px;
      height: 16px;
    }
  }

  .category__action--edit {
    color: var(--cp-primary);

    &:is(:hover, :focus-visible) {
      color: var(--cp-primary-hover);
    }
  }

  .category__action--delete {
    color: var(--cp-secondary);

    &:is(:hover, :focus-visible) {
      color: var(--cp-secondary-hi);
    }
  }

  .category__add {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    justify-content: center;
    align-items: center;
    width: 100%;
    height: 100%;
    min-height: 100px;
    padding: 1rem;
    border: 2px dashed var(--cp-secondary);
    color: var(--cp-secondary);
    font-family: var(--cp-mono);
    font-size: 0.875rem;
    line-height: 1.25rem;
    transition: background-color 200ms, border-color 200ms, color 200ms;

    &:is(:hover, :focus-visible) {
      border-color: var(--cp-accent);
      background: color-mix(in sRGB, var(--cp-surface-2) 88%, transparent);
      color: var(--cp-accent);
    }

    :global(svg) {
      width: 24px;
      height: 24px;
    }
  }
</style>
