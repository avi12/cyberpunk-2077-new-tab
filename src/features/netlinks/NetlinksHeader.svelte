<script lang="ts">
  import { AnalyticsAction } from "@/lib/analytics/definitions";
  import { misfiledBookmarks, sortIntoCategories } from "@/features/netlinks/bookmarks/bookmarks.svelte";
  import iconSave from "@/assets/icons/edit/save.svg?raw";
  import iconSettings from "@/assets/icons/panels/settings.svg?raw";
  import { withViewTransition } from "@/lib/effects/view-transition";

  const EDIT_LABEL = "Edit netlinks";
  const TRANSFER_LABEL = "Export, import or back up netlinks";

  let { isEditing = $bindable(), onTransferOpen }: {
    isEditing: boolean;
    onTransferOpen: () => void;
  } = $props();

  const misfiledCount = $derived(misfiledBookmarks().length);
  const isEverythingFiled = $derived(misfiledCount === 0);
  const sortLabel = $derived.by(() => {
    if (isEverythingFiled) {
      return "Every link already sits in the section that fits it";
    }

    return `Move ${misfiledCount} link(s) into the section that fits`;
  });
</script>

<header class="netlinks__header">
  <h2 class="cyber-section-title"><span class="hover-glitch" data-text="NETLINKS">NETLINKS</span></h2>
  <div class="netlinks__controls">
    {#if isEditing}
      <!-- The tooltip's `::after` joins the accessible name, so text content alone would read "SORT" plus the hint -->
      <button
        class="netlinks__sort"
        aria-label={sortLabel}
        data-analytics={AnalyticsAction.NETLINKS_SORTED}
        data-tooltip={sortLabel}
        disabled={isEverythingFiled}
        onclick={sortIntoCategories}
        type="button">SORT</button>
      <button
        class="netlinks__icon-button"
        aria-label={TRANSFER_LABEL}
        data-analytics={AnalyticsAction.NETLINKS_TRANSFER_OPENED}
        data-tooltip={TRANSFER_LABEL}
        onclick={onTransferOpen}
        type="button">
        {@html iconSave}
      </button>
      <button class="netlinks__save" data-analytics={AnalyticsAction.NETLINKS_EDIT_FINISHED} onclick={() => withViewTransition(() => (isEditing = false))} type="button">SAVE</button>
    {:else}
      <button class="netlinks__icon-button" aria-label={EDIT_LABEL} data-analytics={AnalyticsAction.NETLINKS_EDIT_TOGGLED} data-tooltip={EDIT_LABEL} onclick={() => withViewTransition(() => (isEditing = true))} type="button">
        {@html iconSettings}
      </button>
    {/if}
  </div>
</header>

<style>
  .netlinks__header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 1rem;
  }

  .netlinks__controls {
    display: flex;
    gap: 0.5rem;
    align-items: center;
  }

  .netlinks__save,
  .netlinks__sort {
    padding: 0.25rem 0.75rem;
    border: 1px solid var(--cp-primary);
    color: var(--cp-primary);
    font-family: var(--cp-mono);

    &:is(:hover, :focus-visible):not(:disabled) {
      border-color: var(--cp-primary-hover);
      color: var(--cp-primary-hover);
    }
  }

  .netlinks__sort {
    border-color: var(--cp-secondary);
    color: var(--cp-secondary);
    transition: border-color 200ms, color 200ms, opacity 200ms;

    &:disabled {
      opacity: 0.4;
    }

    &:is(:hover, :focus-visible):not(:disabled) {
      border-color: var(--cp-secondary-hi);
      color: var(--cp-secondary-hi);
    }
  }

  .netlinks__icon-button {
    color: var(--cp-secondary);

    &:is(:hover, :focus-visible) {
      color: var(--cp-secondary-hi);
    }

    /* A bare glyph has no box to light, so focus paints in the ring the page's reset holds transparent */
    &:focus-visible {
      outline-color: currentColor;
    }

    :global(svg) {
      width: 20px;
      height: 20px;
    }
  }
</style>
