<script lang="ts">
  import { AnalyticsAction } from "@/lib/analytics/definitions";
  import { importSettings, INVALID_SETTINGS_FILE, settingsSnapshot } from "./settings-file";
  import TransferBackup, { JSON_ACCEPT, Transfer } from "./TransferBackup.svelte";
  import { backupState } from "@/ui/AccountBackup.svelte";
  import { dropZone } from "@/lib/drag/drop-zone";
  import iconCloud from "@/assets/icons/weather/cloud.svg?raw";
  import iconDownload from "@/assets/icons/edit/download.svg?raw";
  import iconTriangleAlert from "@/assets/icons/status/triangle-alert.svg?raw";
  import iconUpload from "@/assets/icons/edit/upload.svg?raw";
  import Modal from "@/ui/Modal.svelte";

  const {
    isOpen,
    onClose
  }: {
    isOpen: boolean;
    onClose: () => void;
  } = $props();

  /** What is left of the area's own limit once the keys, the record and the netlinks backup are counted. */
  const MAX_SNAPSHOT_LENGTH = 80_000;

  const transfer = new Transfer({
    backup: {
      name: "settings",
      maxLength: MAX_SNAPSHOT_LENGTH,
      tooBigMessage: "Too much to fit in your browser account"
    },
    fileStem: "Cyberpunk-settings",
    invalidMessage: INVALID_SETTINGS_FILE,
    takeSnapshot: settingsSnapshot,
    restoreSnapshot: importSettings
  });

  let isConfirmingImport = $state(false);

  /** A file dropped before the overwrite warning was shown waits for its confirmation. */
  let waitingFile = $state<File | null>(null);

  $effect(() => {
    if (!isOpen) {
      transfer.reset();
      isConfirmingImport = false;
      waitingFile = null;

      return;
    }

    void transfer.loadBackupTime();
  });

  async function importFrom(file: File) {
    try {
      await importSettings(await file.text());
      location.reload();
    } catch (thrown) {
      transfer.showError(thrown);
    }
  }
</script>

{#snippet overwriteWarning()}
  <p class="system__warning">
    {@html iconTriangleAlert}
    This will overwrite your current settings!
  </p>
{/snippet}

{#snippet cancel(onCancel: () => void)}
  <button class="cyber-button cyber-button--ghost cyber-button--block" data-analytics={AnalyticsAction.SETTINGS_IMPORT_CANCELLED} onclick={onCancel} type="button">
    Cancel
  </button>
{/snippet}

<Modal {isOpen} {onClose} title="System Settings">
  {#if isConfirmingImport}
    <div class="stack">
      {@render overwriteWarning()}
      <input
        id="settings-import"
        class="visually-hidden"
        accept={JSON_ACCEPT}
        onchange={event => {
          const [file] = event.currentTarget.files ?? [];
          if (file) {
            void importFrom(file);
          }
        }}
        type="file" />
      {#if waitingFile}
        {@const file = waitingFile}
        <button
          class="cyber-button cyber-button--primary cyber-button--action"
          data-analytics={AnalyticsAction.SETTINGS_IMPORTED}
          onclick={() => void importFrom(file)}
          type="button">
          {@html iconUpload}
          Import {file.name}
        </button>
      {:else}
        <label
          class="drop-zone"
          {@attach dropZone({
            accept: JSON_ACCEPT,
            onFile: file => void importFrom(file)
          })}
          data-analytics={AnalyticsAction.SETTINGS_IMPORT_CHOSEN}
          for="settings-import">
          {@html iconUpload}
          <span>Drop your settings file here</span>
          <span class="drop-zone__hint">or click to pick one</span>
        </label>
      {/if}
      {@render cancel(() => {
        isConfirmingImport = false;
        waitingFile = null;
      })}
    </div>
  {:else if transfer.isConfirmingRestore}
    <div class="stack">
      {@render overwriteWarning()}
      <p class="cyber-note">{backupState(transfer.backupAtMs)}</p>
      <button
        class="cyber-button cyber-button--primary cyber-button--action"
        data-analytics={AnalyticsAction.SETTINGS_BACKUP_RESTORED}
        disabled={transfer.isWorking}
        onclick={() => void transfer.restore()}
        type="button">
        {@html iconCloud}
        Restore it
      </button>
      {@render cancel(() => (transfer.isConfirmingRestore = false))}
    </div>
  {:else}
    <div class="stack">
      <button
        class="cyber-button cyber-button--cyan cyber-button--action"
        data-analytics={AnalyticsAction.SETTINGS_EXPORTED}
        onclick={() => transfer.saveToFile()}
        type="button">
        {@html iconDownload}
        Export Settings
      </button>
      <button
        class="drop-zone"
        {@attach dropZone({
          accept: JSON_ACCEPT,
          onFile: file => {
            waitingFile = file;
            transfer.error = "";
            isConfirmingImport = true;
          }
        })}
        onclick={() => (isConfirmingImport = true)}
        type="button">
        {@html iconUpload}
        <span>Drop a settings file here</span>
        <span class="drop-zone__hint">or click to import one</span>
      </button>

      <TransferBackup {transfer} />
    </div>
  {/if}

  {#if transfer.error}
    <p class="cyber-error">{transfer.error}</p>
  {/if}
</Modal>

<style>
  .system__warning {
    display: flex;
    gap: 0.5rem;
    align-items: center;
    color: var(--cp-secondary);
    font-family: var(--cp-mono);

    :global(svg) {
      width: 24px;
      height: 24px;
    }
  }
</style>
