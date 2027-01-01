<script lang="ts">
  import AddCategory from "@/features/netlinks/categories/AddCategory.svelte";
  import type { Bookmark } from "@/lib/storage/schema";
  import { allCategories, bookmarksIn, saveBookmark } from "@/features/netlinks/bookmarks/bookmarks.svelte";
  import { deleteCategory, normalizeName, renameCategory } from "@/features/netlinks/categories/categories";
  import BookmarkForm from "@/features/netlinks/bookmarks/BookmarkForm.svelte";
  import { arrowFocus } from "@/lib/arrow-focus";
  import CategorySection from "@/features/netlinks/categories/CategorySection.svelte";
  import DeleteCategoryModal from "@/features/netlinks/categories/DeleteCategoryModal.svelte";
  import EmptyGrid from "./EmptyGrid.svelte";
  import NameForm from "@/features/netlinks/categories/NameForm.svelte";
  import NetlinksHeader from "./NetlinksHeader.svelte";
  import NetlinksTransferModal from "@/features/netlinks/transfer/NetlinksTransferModal.svelte";
  import { SEEDED_CATEGORY } from "@/lib/storage/defaults";
  import { settings } from "@/lib/storage/settings.svelte";
  import { sortable } from "@/lib/drag/sortable.svelte";

  let isEditing = $state(false);
  let linkFormCategory = $state<string | null>(null);
  let bookmarkToEdit = $state<Bookmark | null>(null);
  let renamingCategory = $state<string | null>(null);
  let renameDraft = $state("");
  let pendingDelete = $state<string | null>(null);
  let isTransferOpen = $state(false);

  const categories = $derived(allCategories());
  const isGridEmpty = $derived(settings.bookmarks.current.length === 0);
  const visibleCategories = $derived(categories.filter(name => isEditing || bookmarksIn(name).length > 0));

  function openNewLinkForm(category: string) {
    bookmarkToEdit = null;
    linkFormCategory = category;
  }

  function closeForm() {
    linkFormCategory = null;
    bookmarkToEdit = null;
  }

  function confirmRename() {
    const from = renamingCategory;
    const to = normalizeName(renameDraft);
    const isNameChanged = from !== null && to !== "" && to !== from;
    if (isNameChanged) {
      if (categories.includes(to)) {
        return;
      }

      renameCategory({
        from,
        to
      });
    }

    renamingCategory = null;
  }

  function requestDeleteCategory(category: string) {
    if (bookmarksIn(category).length > 0) {
      pendingDelete = category;

      return;
    }

    deleteCategory(category);
  }
</script>

{#snippet linkForm(category: string)}
  {#key bookmarkToEdit?.id ?? "new"}
    <BookmarkForm
      {bookmarkToEdit}
      {category}
      onCancel={closeForm}
      onSubmit={draft => {
        saveBookmark({
          id: bookmarkToEdit?.id,
          draft
        });
        closeForm();
      }} />
  {/key}
{/snippet}

<nav class="page-section netlinks" aria-label="Netlinks">
  <NetlinksHeader onTransferOpen={() => (isTransferOpen = true)} bind:isEditing />

  <div
    {@attach arrowFocus}
    {@attach sortable(() => ({
      ids: visibleCategories,
      disabled: !isEditing,
      handle: ".category__grip",
      onReorder: next => {
        // Only the visible subset is dragged; hidden categories keep their place at the end
        settings.categoryOrder.current = [...next, ...categories.filter(name => !next.includes(name))];
      }
    }))}>
    {#each visibleCategories as category (category)}
      <div data-sortable-id={category}>
        {#if renamingCategory === category}
          <NameForm
            confirmLabel="SAVE"
            heading="EDIT CATEGORY"
            onCancel={() => (renamingCategory = null)}
            onConfirm={confirmRename}
            variant="cyan"
            bind:value={renameDraft} />
        {:else}
          <CategorySection
            {category}
            editingBookmarkId={bookmarkToEdit?.id ?? null}
            isAddingLink={linkFormCategory === category}
            {isEditing}
            {linkForm}
            onAddBookmark={() => openNewLinkForm(category)}
            onDeleteCategory={() => requestDeleteCategory(category)}
            onEditBookmark={bookmark => (bookmarkToEdit = bookmark)}
            onEditCategory={() => {
              renamingCategory = category;
              renameDraft = category;
            }} />
        {/if}
      </div>
    {/each}
  </div>

  <!-- An empty grid draws no sections to host the form, so the first link's form is drawn on its own -->
  {#if isGridEmpty && !isEditing && linkFormCategory}
    <div class="netlink-grid">{@render linkForm(linkFormCategory)}</div>
  {:else if isGridEmpty}
    <EmptyGrid {isEditing} onAddLink={() => openNewLinkForm(SEEDED_CATEGORY)} />
  {/if}

  <AddCategory {isEditing} />
</nav>

<NetlinksTransferModal isOpen={isTransferOpen} onClose={() => (isTransferOpen = false)} />

<DeleteCategoryModal category={pendingDelete} onClose={() => (pendingDelete = null)} />
