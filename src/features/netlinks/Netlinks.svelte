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
  import { LinkFormKind } from "@/features/netlinks/bookmarks/link-form";
  import type { LinkForm } from "@/features/netlinks/bookmarks/link-form";
  import NameForm from "@/features/netlinks/categories/NameForm.svelte";
  import NetlinksHeader from "./NetlinksHeader.svelte";
  import NetlinksTransferModal from "@/features/netlinks/transfer/NetlinksTransferModal.svelte";
  import { SEEDED_CATEGORY } from "@/lib/storage/defaults";
  import { settings } from "@/lib/storage/settings.svelte";
  import { sortable } from "@/lib/drag/sortable.svelte";

  let isEditing = $state(false);
  let openForm = $state.raw<LinkForm>({ kind: LinkFormKind.CLOSED });
  let renamingCategory = $state<string | null>(null);
  let renameDraft = $state("");
  let pendingDelete = $state<string | null>(null);
  let isTransferOpen = $state(false);

  const categories = $derived(allCategories());
  const isGridEmpty = $derived(settings.bookmarks.current.length === 0);
  const visibleCategories = $derived(categories.filter(name => isEditing || bookmarksIn(name).length > 0));

  const newLinkCategory = $derived.by(() => {
    if (openForm.kind !== LinkFormKind.NEW) {
      return null;
    }

    return openForm.category;
  });
  const bookmarkToEdit = $derived.by(() => {
    if (openForm.kind !== LinkFormKind.EDIT) {
      return null;
    }

    const { bookmarkId } = openForm;

    return settings.bookmarks.current.find(bookmark => bookmark.id === bookmarkId) ?? null;
  });

  function openNewLinkForm(category: string) {
    openForm = {
      kind: LinkFormKind.NEW,
      category
    };
  }

  function closeForm() {
    openForm = { kind: LinkFormKind.CLOSED };
  }

  /** A form belongs to the mode it was opened in, which decides where it is drawn. */
  function setEditing(isStarting: boolean) {
    isEditing = isStarting;
    closeForm();
  }

  /** A blank title is looked up first, and by then another form may be open, which this must not close. */
  function submitForm({ form, draft }: { form: LinkForm; draft: Omit<Bookmark, "id"> }) {
    saveBookmark({
      id: form.kind === LinkFormKind.EDIT ? form.bookmarkId : undefined,
      draft
    });

    if (form === openForm) {
      closeForm();
    }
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
  {#key openForm}
    <BookmarkForm
      {bookmarkToEdit}
      {category}
      form={openForm}
      onCancel={closeForm}
      onSubmit={submitForm} />
  {/key}
{/snippet}

<nav class="page-section netlinks" aria-label="Netlinks">
  <NetlinksHeader onTransferOpen={() => (isTransferOpen = true)} bind:isEditing={() => isEditing, setEditing} />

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
            isAddingLink={newLinkCategory === category}
            {isEditing}
            {linkForm}
            onAddBookmark={() => openNewLinkForm(category)}
            onDeleteCategory={() => requestDeleteCategory(category)}
            onEditBookmark={bookmark => {
              openForm = {
                kind: LinkFormKind.EDIT,
                bookmarkId: bookmark.id
              };
            }}
            onEditCategory={() => {
              renamingCategory = category;
              renameDraft = category;
            }} />
        {/if}
      </div>
    {/each}
  </div>

  <!--
    Sections host the form only in edit mode, so the first link's form is drawn on its own. It stays when
    another tab fills the grid meanwhile, or the draft would go with it.
  -->
  {#if !isEditing && newLinkCategory}
    <div class="netlink-grid">{@render linkForm(newLinkCategory)}</div>
  {:else if isGridEmpty}
    <EmptyGrid {isEditing} onAddLink={() => openNewLinkForm(SEEDED_CATEGORY)} />
  {/if}

  <AddCategory {isEditing} />
</nav>

<NetlinksTransferModal isOpen={isTransferOpen} onClose={() => (isTransferOpen = false)} />

<DeleteCategoryModal category={pendingDelete} onClose={() => (pendingDelete = null)} />
