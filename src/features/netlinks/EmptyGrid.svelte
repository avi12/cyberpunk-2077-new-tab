<script lang="ts">
  import { AnalyticsAction } from "@/lib/analytics/definitions";
  import DashedButton from "./DashedButton.svelte";
  import iconDownload from "@/assets/icons/edit/download.svg?raw";
  import iconPlus from "@/assets/icons/edit/plus.svg?raw";
  import { importTopSites } from "./top-sites";
  import { settings } from "@/lib/storage/settings.svelte";

  const { isEditing, onAddLink }: {
    isEditing: boolean;
    onAddLink: () => void;
  } = $props();
</script>

<p class="netlinks__empty">Nothing saved yet - pull in the sites you visit most, or add your own</p>
<div class="netlinks__empty-actions">
  <DashedButton
    analytics={AnalyticsAction.NETLINKS_TOP_SITES_IMPORTED}
    icon={iconDownload}
    label="IMPORT MOST VISITED"
    onclick={async () => {
      const imported = await importTopSites();
      if (imported) {
        settings.bookmarks.current = imported;
      }
    }} />
  <!-- Editing draws every section, each with its own add tile -->
  {#if !isEditing}
    <DashedButton analytics={AnalyticsAction.NETLINK_ADD_OPENED} icon={iconPlus} label="ADD LINK" onclick={onAddLink} />
  {/if}
</div>

<style>
  .netlinks__empty {
    margin-bottom: 0.75rem;
    color: var(--cp-text-dim);
    font-family: var(--cp-mono);
    text-align: center;
  }

  .netlinks__empty-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.75rem;
  }
</style>
