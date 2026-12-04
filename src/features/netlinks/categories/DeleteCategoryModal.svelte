<script lang="ts">
  import { AnalyticsAction } from "@/lib/analytics/definitions";
  import { bookmarksIn } from "@/features/netlinks/bookmarks/bookmarks.svelte";
  import { deleteCategory } from "./categories";
  import iconTriangleAlert from "@/assets/icons/status/triangle-alert.svg?raw";
  import Modal from "@/ui/Modal.svelte";

  const { category, onClose }: {
    category: string | null;
    onClose: () => void;
  } = $props();

  const bookmarkCount = $derived.by(() => {
    if (!category) {
      return 0;
    }

    return bookmarksIn(category).length;
  });
</script>

<Modal isOpen={category !== null} {onClose} variant="warning">
  <header class="warning__heading">
    {@html iconTriangleAlert}
    <h2 class="warning__title">Warning</h2>
  </header>
  <p class="warning__body">
    Deleting the category "{category}" will also delete all {bookmarkCount} bookmark(s) in it.
    This can't be undone
  </p>
  <div class="row">
    <button
      class="cyber-button cyber-button--primary cyber-button--grow"
      data-analytics={AnalyticsAction.CATEGORY_DELETE_CONFIRMED}
      onclick={() => {
        if (!category) {
          return;
        }

        deleteCategory(category);
        onClose();
      }}
      type="button">
      DELETE
    </button>
    <button
      class="cyber-button cyber-button--ghost cyber-button--grow"
      data-analytics={AnalyticsAction.CATEGORY_DELETE_CANCELLED}
      onclick={onClose}
      type="button">
      CANCEL
    </button>
  </div>
</Modal>

<style>
  .warning__heading {
    display: flex;
    gap: 0.5rem;
    align-items: center;
    margin-bottom: 1rem;
    color: var(--cp-secondary);

    :global(svg) {
      width: 24px;
      height: 24px;
    }
  }

  .warning__title {
    color: var(--cp-accent);
    font-family: var(--cp-mono);
    font-size: 1.25rem;
    line-height: 1.75rem;
    text-transform: uppercase;
  }

  .warning__body {
    margin-bottom: 1rem;
    color: var(--cp-text);
    font-family: var(--cp-mono);
  }
</style>
