<script lang="ts">
  import { AnalyticsAction } from "@/lib/analytics/definitions";
  import { ImportMode, importNetlinks, INVALID_NETLINKS_FILE, netlinksSnapshot, readNetlinksFile } from "./netlinks-file";
  import TransferBackup, { JSON_ACCEPT, Transfer } from "@/features/settings/TransferBackup.svelte";
  import { backupState } from "@/ui/AccountBackup.svelte";
  import iconCloud from "@/assets/icons/weather/cloud.svg?raw";
  import iconDownload from "@/assets/icons/edit/download.svg?raw";
  import { dropZone } from "@/lib/drag/drop-zone";
  import Modal from "@/ui/Modal.svelte";
  import iconTriangleAlert from "@/assets/icons/status/triangle-alert.svg?raw";
  import iconUpload from "@/assets/icons/edit/upload.svg?raw";

  const {
    isOpen,
    onClose
  }: {
    isOpen: boolean;
    onClose: () => void;
  } = $props();

  // Kept apart from the settings backup so restoring links never restores an old wallpaper too. The
  // sync area is shared: this is what is left after the settings backup's 80,000 characters and the
  // keys - still around a hundred cards at about 150 characters each
  const MAX_SNAPSHOT_LENGTH = 16_000;

  const transfer = new Transfer({
    backup: {
      name: "netlinks",
      maxLength: MAX_SNAPSHOT_LENGTH,
      tooBigMessage: "Too many netlinks to fit in your browser account"
    },
    fileStem: "Cyberpunk-netlinks",
    invalidMessage: INVALID_NETLINKS_FILE,
    takeSnapshot: netlinksSnapshot,
    // Replaces rather than merges, or links deleted since the backup would come back
    restoreSnapshot: json => importNetlinks({
      json,
      mode: ImportMode.REPLACE
    })
  });

  let pendingImportFile = $state<File | null>(null);
  let arrivingNetlinkCount = $state(0);

  $effect(() => {
    if (!isOpen) {
      transfer.reset();
      pendingImportFile = null;

      return;
    }

    void transfer.loadBackupTime();
  });

  async function validateArrivingFile(file: File) {
    try {
      arrivingNetlinkCount = readNetlinksFile(await file.text()).bookmarks?.length ?? 0;
      transfer.error = "";
      pendingImportFile = file;
    } catch (thrown) {
      transfer.showError(thrown);
      pendingImportFile = null;
    }
  }

  async function importAs(mode: ImportMode) {
    const file = pendingImportFile;
    if (!file) {
      return;
    }

    await transfer.applyAndReload(async () => importNetlinks({
      json: await file.text(),
      mode
    }));
  }
</script>

{#snippet cancel(onCancel: () => void)}
  <button class="cyber-button cyber-button--ghost cyber-button--block" data-analytics={AnalyticsAction.NETLINKS_TRANSFER_CANCELLED} onclick={onCancel} type="button">
    Cancel
  </button>
{/snippet}

<Modal {isOpen} {onClose} title="Netlinks">
  {#if pendingImportFile}
    <div class="stack">
      <p class="cyber-note transfer__centred">
        {pendingImportFile.name} - {arrivingNetlinkCount} netlink{#if arrivingNetlinkCount !== 1}
          s
        {/if}
      </p>
      <button
        class="cyber-button cyber-button--cyan cyber-button--action"
        data-analytics={AnalyticsAction.NETLINKS_IMPORTED_MERGE}
        disabled={transfer.isWorking}
        onclick={() => void importAs(ImportMode.MERGE)}
        type="button">
        {@html iconUpload}
        Add them to mine
      </button>
      <button
        class="cyber-button cyber-button--danger cyber-button--action"
        data-analytics={AnalyticsAction.NETLINKS_IMPORTED_REPLACE}
        disabled={transfer.isWorking}
        onclick={() => void importAs(ImportMode.REPLACE)}
        type="button">
        {@html iconTriangleAlert}
        Replace mine entirely
      </button>
      {@render cancel(() => (pendingImportFile = null))}
    </div>
  {:else if transfer.isConfirmingRestore}
    <div class="stack">
      <p class="transfer__warning">
        {@html iconTriangleAlert}
        This replaces the netlinks you have now
      </p>
      <p class="cyber-note transfer__centred">{backupState(transfer.backupAtMs)}</p>
      <button
        class="cyber-button cyber-button--primary cyber-button--action"
        data-analytics={AnalyticsAction.NETLINKS_BACKUP_RESTORED}
        disabled={transfer.isWorking}
        onclick={() => void transfer.restore()}
        type="button">
        {@html iconCloud}
        Restore them
      </button>
      {@render cancel(() => (transfer.isConfirmingRestore = false))}
    </div>
  {:else}
    <div class="stack">
      <p class="cyber-note transfer__centred">Your netlinks alone - not your name, your wallpaper or anything else</p>
      <button class="cyber-button cyber-button--cyan cyber-button--action" data-analytics={AnalyticsAction.NETLINKS_EXPORTED} onclick={() => transfer.saveToFile()} type="button">
        {@html iconDownload}
        Export netlinks
      </button>

      <input
        id="netlinks-import"
        class="visually-hidden"
        accept={JSON_ACCEPT}
        onchange={event => {
          const [file] = event.currentTarget.files ?? [];
          if (file) {
            void validateArrivingFile(file);
          }
        }}
        type="file" />
      <label
        class="drop-zone"
        {@attach dropZone({
          accept: JSON_ACCEPT,
          onFile: file => void validateArrivingFile(file)
        })}
        for="netlinks-import">
        {@html iconUpload}
        <span>Drop a netlinks file here</span>
        <span class="drop-zone__hint">or click to pick one</span>
      </label>

      <TransferBackup {transfer} />
    </div>
  {/if}

  {#if transfer.error}
    <p class="cyber-error" role="alert">{transfer.error}</p>
  {/if}
</Modal>

<style>
  .transfer__centred {
    margin: 0;
    text-align: center;
  }

  .transfer__warning {
    display: flex;
    gap: 0.5rem;
    justify-content: center;
    align-items: center;
    margin: 0;
    color: var(--cp-accent);
    font-family: var(--cp-mono);
    font-size: 0.8125rem;
    line-height: 1.125rem;
  }

  .transfer__warning :global(svg) {
    width: 20px;
    height: 20px;
  }
</style>
