<script lang="ts" module>
  import AccountBackup from "@/ui/AccountBackup.svelte";
  import { downloadFile, jsonFileName } from "@/lib/download";
  import { slicedBackup } from "@/lib/storage/sliced-backup";
  import { isError } from "@/lib/validation/error-guards";

  export const JSON_ACCEPT = ".json,application/json";

  interface TransferOptions {
    backup: Parameters<typeof slicedBackup>[0];
    fileStem: string;
    invalidMessage: string;
    takeSnapshot: () => unknown;
    restoreSnapshot: (json: string) => Promise<void>;
  }

  /** The file export and the browser account backup, which the settings and netlinks panels share. */
  export class Transfer {
    isConfirmingRestore = $state(false);
    isWorking = $state(false);
    backupAtMs = $state<number | null>(null);
    error = $state("");

    readonly #options: TransferOptions;
    readonly #backup: ReturnType<typeof slicedBackup>;

    constructor(options: TransferOptions) {
      this.#options = options;
      this.#backup = slicedBackup(options.backup);
    }

    reset() {
      this.isConfirmingRestore = false;
      this.error = "";
    }

    async loadBackupTime() {
      this.backupAtMs = await this.#backup.takenAtMs();
    }

    showError(thrown: unknown) {
      this.error = isError(thrown) ? thrown.message : this.#options.invalidMessage;
    }

    saveToFile() {
      try {
        downloadFile({
          name: jsonFileName(this.#options.fileStem),
          // Indented, since a person may open the file
          contents: JSON.stringify(this.#options.takeSnapshot(), null, 2),
          mimeType: "application/json"
        });
      } catch (thrown) {
        this.showError(thrown);
      }
    }

    async backUp() {
      this.isWorking = true;
      try {
        // No indenting: every byte counts against the sync quota
        this.backupAtMs = await this.#backup.keep(JSON.stringify(this.#options.takeSnapshot()));
        this.error = "";
      } catch (thrown) {
        this.showError(thrown);
      } finally {
        this.isWorking = false;
      }
    }

    /** Stays busy after a success, since the page is on its way out. */
    async applyAndReload(apply: () => Promise<void>) {
      this.isWorking = true;
      try {
        await apply();
        location.reload();
      } catch (thrown) {
        this.showError(thrown);
        this.isWorking = false;
      }
    }

    async restore() {
      await this.applyAndReload(async () => this.#options.restoreSnapshot(await this.#backup.read()));
    }

    async forget() {
      await this.#backup.drop();
      this.backupAtMs = null;
    }
  }
</script>

<script lang="ts">
  const { transfer }: { transfer: Transfer } = $props();
</script>

<AccountBackup
  isWorking={transfer.isWorking}
  onBackUp={() => void transfer.backUp()}
  onForget={() => void transfer.forget()}
  onRestore={() => (transfer.isConfirmingRestore = true)}
  takenAtMs={transfer.backupAtMs} />
