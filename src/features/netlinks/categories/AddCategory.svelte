<script lang="ts">
  import { AnalyticsAction } from "@/lib/analytics/definitions";
  import { addCategory, normalizeName } from "./categories";
  import { allCategories } from "@/features/netlinks/bookmarks/bookmarks.svelte";
  import DashedButton from "@/features/netlinks/DashedButton.svelte";
  import iconPlus from "@/assets/icons/edit/plus.svg?raw";
  import NameForm from "./NameForm.svelte";

  // Stays mounted outside edit mode, so a half-typed name survives leaving and re-entering it
  const { isEditing }: { isEditing: boolean } = $props();

  let isAddingCategory = $state(false);
  let newCategoryName = $state("");

  function closeAddCategory() {
    newCategoryName = "";
    isAddingCategory = false;
  }

  function confirmAddCategory() {
    const name = normalizeName(newCategoryName);
    const isNameFree = name !== "" && !allCategories().includes(name);
    if (!isNameFree) {
      return;
    }

    addCategory(name);
    closeAddCategory();
  }
</script>

{#if isEditing}
  <div class="netlinks__add-category">
    {#if isAddingCategory}
      <NameForm
        confirmLabel="ADD"
        heading="ADD NEW CATEGORY"
        onCancel={closeAddCategory}
        onConfirm={confirmAddCategory}
        variant="primary"
        bind:value={newCategoryName} />
    {:else}
      <DashedButton
        analytics={AnalyticsAction.CATEGORY_ADD_OPENED}
        icon={iconPlus}
        label="ADD CATEGORY"
        onclick={() => (isAddingCategory = true)} />
    {/if}
  </div>
{/if}

<style>
  .netlinks__add-category {
    margin-top: 1rem;
  }
</style>
