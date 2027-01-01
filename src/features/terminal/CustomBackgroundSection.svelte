<script lang="ts">
  import { AnalyticsAction } from "@/lib/analytics/definitions";
  import { BACKGROUND_BRIGHTNESS_MAX, BACKGROUND_BRIGHTNESS_MIN, BackgroundMediaType } from "@/lib/storage/schema";
  import { BACKGROUND_COLORS, BACKGROUND_IMAGES, DEFAULT_BACKGROUND, DEFAULT_BACKGROUND_BRIGHTNESS } from "@/lib/storage/defaults";
  import { CACHED_MEDIA_PREFIX, clearMedia, MediaSlot, saveMedia } from "@/lib/storage/media-store";
  import { dropZone } from "@/lib/drag/drop-zone";
  import { fetchBlob } from "@/features/widgets/cors-proxy";
  import { LatestRun } from "@/lib/latest-run.svelte";
  import iconImage from "@/assets/icons/panels/image.svg?raw";
  import PanelSection from "@/ui/PanelSection.svelte";
  import { settings } from "@/lib/storage/settings.svelte";
  import iconTrash2 from "@/assets/icons/edit/trash2.svg?raw";
  import iconUpload from "@/assets/icons/edit/upload.svg?raw";
  import iconVideo from "@/assets/icons/panels/video.svg?raw";
  import iconXMark from "@/assets/icons/edit/x-mark.svg?raw";

  type UploadableMedia = BackgroundMediaType.IMAGE | BackgroundMediaType.VIDEO;

  const BRIGHTNESS_STEP = 5;

  const MEDIA_KINDS = {
    [BackgroundMediaType.IMAGE]: {
      value: BackgroundMediaType.IMAGE,
      label: "Image",
      accept: "image/*",
      name: "an image",
      icon: iconImage,
      exampleUrl: "https://example.com/image.jpg"
    },
    [BackgroundMediaType.VIDEO]: {
      value: BackgroundMediaType.VIDEO,
      label: "Video",
      accept: "video/mp4,video/webm",
      name: "a video",
      icon: iconVideo,
      exampleUrl: "https://example.com/video.mp4"
    }
  } as const;

  let mediaKind = $state<UploadableMedia>(BackgroundMediaType.IMAGE);
  let urlEntry = $state<string | null>(null);
  let error = $state("");

  const download = new LatestRun();

  const background = $derived(settings.background.current);
  const selectedKind = $derived(MEDIA_KINDS[mediaKind]);
  const brightness = $derived(settings.backgroundBrightness.current);
  const isCustom = $derived(![...BACKGROUND_COLORS, ...BACKGROUND_IMAGES].some(({ value }) => value === background));

  /** A link is downloaded too, so the page paints from disk rather than depending on the host. */
  async function storeBackground({ blob, kind }: {
    blob: Blob;
    kind: UploadableMedia;
  }) {
    try {
      await saveMedia({
        slot: MediaSlot.BACKGROUND,
        blob,
        type: kind
      });
    } catch {
      // Out of quota - keeping the previous background is the safe outcome
      error = "No room left to store that one";

      return;
    }

    settings.backgroundMediaType.current = kind;
    settings.backgroundMediaVersion.current += 1;
    settings.background.current = `${CACHED_MEDIA_PREFIX}${kind}`;
    urlEntry = null;
    error = "";
  }

  async function storeLinkedMedia(entered: string) {
    const url = entered.trim().replace(/^http:\/\//, "https://");
    if (!url) {
      return;
    }

    const kind = mediaKind;
    const replaced = background;
    error = "";
    const landed = await download.run(() => fetchBlob({ url }));

    // Another section, or another tab, may have picked a background while this one was on its way
    const isStillWanted = background === replaced;
    if (!landed || !isStillWanted) {
      return;
    }

    const blob = landed.answer;
    if (!blob?.type.startsWith(`${kind}/`)) {
      error = `That link did not answer with ${MEDIA_KINDS[kind].name}`;

      return;
    }

    await storeBackground({
      blob,
      kind
    });
  }

  function storeUpload(file: File) {
    download.cancel();
    void storeBackground({
      blob: file,
      kind: mediaKind
    });
  }

  async function clearCustom() {
    download.cancel();
    await clearMedia(MediaSlot.BACKGROUND);
    settings.backgroundMediaType.current = BackgroundMediaType.NONE;
    settings.background.current = DEFAULT_BACKGROUND;
  }
</script>

<PanelSection badge={isCustom ? "Active" : undefined} title="Custom Background">
  <div class="custom">
    <div class="row">
      {#each Object.values(MEDIA_KINDS) as option (option.value)}
        <button
          class="option-button custom__kind"
          aria-pressed={mediaKind === option.value}
          data-analytics={AnalyticsAction.BACKGROUND_KIND_PICKED}
          onclick={() => (mediaKind = option.value)}
          type="button">
          {@html option.icon}
          {option.label}
        </button>
      {/each}
    </div>

    <div>
      <div class="custom__row">
        <span class="cyber-row-label">Boost Brightness</span>
        <span class="custom__value">{brightness}%</span>
      </div>
      <input
        style:--fill="{(brightness / BACKGROUND_BRIGHTNESS_MAX) * 100}%"
        class="brightness-slider"
        aria-label="Boost background brightness"
        max={BACKGROUND_BRIGHTNESS_MAX}
        min={BACKGROUND_BRIGHTNESS_MIN}
        ondblclick={() => (settings.backgroundBrightness.current = DEFAULT_BACKGROUND_BRIGHTNESS)}
        oninput={event => (settings.backgroundBrightness.current = Number.parseInt(event.currentTarget.value, 10))}
        step={BRIGHTNESS_STEP}
        type="range"
        value={brightness} />
    </div>

    {#if urlEntry === null}
      <div class="stack stack--tight">
        <label
          class="drop-zone"
          {@attach dropZone({
            accept: selectedKind.accept,
            onFile: storeUpload
          })}
          for="background-file">
          {@html iconUpload}
          <span>Drop {selectedKind.name} here</span>
          <span class="drop-zone__hint">or click to pick one</span>
        </label>
        <button class="custom__button" data-analytics={AnalyticsAction.BACKGROUND_URL_OPENED} onclick={() => (urlEntry = "")} type="button">
          {@html selectedKind.icon}
          Enter URL
        </button>
        {#if isCustom}
          <button class="custom__button custom__button--danger" data-analytics={AnalyticsAction.BACKGROUND_CLEARED} onclick={() => void clearCustom()} type="button">
            {@html iconTrash2}
            Clear Custom
          </button>
        {/if}
      </div>
    {:else}
      <form
        class="stack stack--tight"
        novalidate
        onsubmit={event => {
          event.preventDefault();
          if (download.isRunning) {
            return;
          }

          void storeLinkedMedia(urlEntry ?? "");
        }}>
        <label class="visually-hidden" for="background-url">Background URL</label>
        <!-- svelte-ignore a11y_autofocus -->
        <input
          id="background-url"
          class="cyber-input custom__input"
          autofocus
          placeholder={selectedKind.exampleUrl}
          type="url"
          bind:value={urlEntry} />
        <div class="row">
          <button
            class="cyber-button cyber-button--primary cyber-button--grow custom__small"
            data-analytics={AnalyticsAction.BACKGROUND_LINKED}
            disabled={download.isRunning}
            type="submit">
            {#if download.isRunning}
              Fetching{:else}Apply{/if}
          </button>
          <button
            class="cyber-button cyber-button--muted custom__small"
            data-analytics={AnalyticsAction.BACKGROUND_URL_CANCELLED}
            onclick={() => {
              download.cancel();
              urlEntry = null;
            }}
            type="button">
            {@html iconXMark}
          </button>
        </div>
      </form>
    {/if}

    {#if error}
      <p class="cyber-error">{error}</p>
    {/if}

    <input
      id="background-file"
      class="visually-hidden"
      accept={selectedKind.accept}
      onchange={event => {
        const [file] = event.currentTarget.files ?? [];
        if (file) {
          storeUpload(file);
        }
      }}
      type="file" />
  </div>
</PanelSection>

<style>
  .custom {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }

  .custom__kind {
    display: flex;
    flex: 1;
    gap: 0.25rem;
    justify-content: center;
    align-items: center;

    /* Cyan, unlike the pink every other option row selects with. */
    &[aria-pressed="true"] {
      background: var(--cp-primary);
      color: var(--cp-on-accent);
    }

    :global(svg) {
      width: 14px;
      height: 14px;
    }
  }

  .custom__row {
    display: flex;
    justify-content: space-between;
    align-items: center;
  }

  .custom__value {
    color: var(--cp-accent);
    font-family: var(--cp-mono);
    font-size: 0.75rem;
    line-height: 1rem;
  }

  .custom__input {
    font-size: 0.875rem;
    line-height: 1.25rem;
  }

  .custom__small {
    padding: 0.5rem;
    font-size: 0.75rem;
    line-height: 1rem;

    :global(svg) {
      width: 16px;
      height: 16px;
    }
  }

  .custom__button {
    display: flex;
    gap: 0.5rem;
    justify-content: center;
    align-items: center;
    width: 100%;
    padding: 0.5rem;
    background: var(--cp-surface-2);
    color: var(--cp-text);
    font-family: var(--cp-mono);
    font-size: 0.75rem;
    line-height: 1rem;
    text-transform: uppercase;

    &:hover {
      background: var(--cp-surface-3);
    }

    :global(svg) {
      width: 16px;
      height: 16px;
    }
  }

  .custom__button--danger {
    background: var(--cp-danger);

    &:hover {
      background: var(--cp-danger-hover);
    }
  }

  .brightness-slider {
    appearance: none;
    width: 100%;
    height: 1px;
    background:
      linear-gradient(
        to right,
        var(--cp-slider-fill) var(--fill),
        color-mix(in sRGB, var(--cp-slider-fill) 30%, transparent) var(--fill)
      );
    outline: none;

    /* Two rules, not a list: a list holding a pseudo-element the engine cannot read is invalid whole. */
    &::-webkit-slider-thumb {
      appearance: none;
      width: 20px;
      height: 10px;
      border: none;
      border-radius: 0;
      background: var(--cp-slider-thumb);
    }

    &::-moz-range-thumb {
      width: 20px;
      height: 10px;
      border: none;
      border-radius: 0;
      background: var(--cp-slider-thumb);
    }
  }
</style>
