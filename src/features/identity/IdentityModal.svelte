<script lang="ts">
  import { AnalyticsAction } from "@/lib/analytics/definitions";
  import { googleAccountName, IS_GOOGLE_ACCOUNT_CONFIGURED } from "./identity";
  import { LatestRun } from "@/lib/latest-run.svelte";
  import iconFingerprint from "@/assets/icons/places/fingerprint.svg?raw";
  import Modal from "@/ui/Modal.svelte";
  import { settings } from "@/lib/storage/settings.svelte";
  import { DEFAULT_USER_NAME } from "@/lib/storage/defaults";
  import { untrack } from "svelte";

  const {
    isOpen,
    onClose
  }: {
    isOpen: boolean;
    onClose: () => void;
  } = $props();

  // Separate from the setting so an emptied field greets by the default, never "Evening, "
  let name = $state(settings.userName.current);
  let error = $state("");

  const accountLookup = new LatestRun();

  $effect(() => {
    if (!isOpen) {
      return;
    }

    // Untracked, since typing writes this setting and would otherwise reset the field it came from
    name = untrack(() => settings.userName.current);
    error = "";

    return () => accountLookup.cancel();
  });

  function rename() {
    settings.userName.current = name.trim() || DEFAULT_USER_NAME;
  }

  async function fillFromGoogle() {
    if (!IS_GOOGLE_ACCOUNT_CONFIGURED) {
      error = "Google sign-in isn't set up in this build";

      return;
    }

    const landed = await accountLookup.run(googleAccountName);
    if (!landed) {
      return;
    }

    if (!landed.answer) {
      error = "No name came back from that account";

      return;
    }

    error = "";
    name = landed.answer;
    rename();
  }
</script>

<!-- `method="dialog"`: nothing to commit, so Enter and Close both just close the dialog -->
<Modal {isOpen} {onClose} title="Identity Override">
  <form class="stack" method="dialog">
    <label class="visually-hidden" for="identity-name">Your name</label>
    <input
      id="identity-name"
      class="cyber-input"
      oninput={() => {
        accountLookup.cancel();
        rename();
      }}
      placeholder="Enter your name"
      type="text"
      bind:value={name} />

    <button
      class="cyber-button cyber-button--ghost identity__from-google"
      data-analytics={AnalyticsAction.GOOGLE_ACCOUNT_USED}
      onclick={() => void fillFromGoogle()}
      type="button">
      {@html iconFingerprint}
      Use Google account
    </button>

    {#if error}
      <p class="cyber-error">{error}</p>
    {/if}

    <button class="cyber-button cyber-button--primary" data-analytics={AnalyticsAction.IDENTITY_CLOSED} type="submit">Close</button>
  </form>
</Modal>

<style>
  .identity__from-google {
    display: flex;
    gap: 0.5rem;
    justify-content: center;
    align-items: center;
    width: 100%;
    font-size: 0.875rem;

    :global(svg) {
      width: 16px;
      height: 16px;
    }
  }
</style>
