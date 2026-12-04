<script lang="ts">
  import { AnalyticsAction } from "@/lib/analytics/definitions";
  import type { emptyDraft } from "./coordinates";

  let { draft = $bindable(), error, isDimmed, isEnabled }: {
    draft: ReturnType<typeof emptyDraft>;
    error: string;
    isDimmed: boolean;
    isEnabled: boolean;
  } = $props();
</script>

<fieldset class="location__fields" class:is-dimmed={isDimmed}>
  <legend class="location__or">Or type it</legend>

  <p class="location__field">
    <label class="location__label" for="location-name">Name</label>
    <input id="location-name" class="cyber-input" type="text" bind:value={draft.name} />
  </p>

  <div class="location__pair">
    <p class="location__field">
      <label class="location__label" for="location-latitude">Latitude</label>
      <input
        id="location-latitude"
        class="cyber-input"
        inputmode="decimal"
        type="text"
        bind:value={draft.latitude} />
    </p>
    <p class="location__field">
      <label class="location__label" for="location-longitude">Longitude</label>
      <input
        id="location-longitude"
        class="cyber-input"
        inputmode="decimal"
        type="text"
        bind:value={draft.longitude} />
    </p>
  </div>

  <button
    class="cyber-button cyber-button--primary location__confirm"
    data-analytics={AnalyticsAction.WEATHER_COORDINATES_USED}
    disabled={!isEnabled}
    type="submit">
    Use these coordinates
  </button>

  {#if error}
    <p class="cyber-error" role="alert">{error}</p>
  {/if}
</fieldset>

<style>
  .location__or {
    padding: 0;
    color: var(--cp-text-dimmer);
    font-family: var(--cp-mono);
    font-size: 0.75rem;
    line-height: 1rem;
    text-transform: uppercase;
  }

  .is-dimmed {
    opacity: 0.55;
    transition: opacity 200ms;

    &:hover,
    &:focus-within {
      opacity: 1;
    }
  }

  .location__fields {
    /*
     * A legend is not a flex item, so the column `gap` never reaches it - block-start padding spaces
     * it instead. A margin on the legend works in Chromium but not reliably in Gecko.
     */
    --cp-field-gap: 0.5rem;

    display: flex;
    flex-direction: column;
    gap: var(--cp-field-gap);
    margin: 0;
    padding-block: var(--cp-field-gap) 0;
    padding-inline: 0;
    border: none;
  }

  .location__field {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
  }

  .location__label {
    color: var(--cp-text-dimmer);
    font-family: var(--cp-mono);
    font-size: 0.75rem;
    line-height: 1rem;
    text-transform: uppercase;
  }

  .location__pair {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0.5rem;
  }

  .location__confirm {
    width: 100%;
    margin-top: 0.25rem;
    font-size: 0.75rem;
    line-height: 1rem;
  }
</style>
