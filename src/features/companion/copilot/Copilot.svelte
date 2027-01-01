<script lang="ts">
  import { AnalyticsAction } from "@/lib/analytics/definitions";
  import iconBot from "@/assets/icons/work/bot.svg?raw";
  import { companion } from "@/features/companion/setup/connection.svelte";
  import { COMPANION_NAME, CompanionState, hasCompanionSpoken, MAX_CARDS } from "@/features/companion/bridge";
  import CompanionNotice from "@/features/companion/setup/CompanionNotice.svelte";
  import type { CopilotCard } from "./copilot";
  import { CopilotKind, rememberedCopilot } from "./copilot";
  import iconExternalLink from "@/assets/icons/edit/external-link.svg?raw";
  import { Glitch } from "@/lib/effects/glitch.svelte";
  import { IS_COMPANION_REACHABLE, IS_MAC } from "@/features/companion/setup/platform";
  import { JOURNEYS_SUPPORT_URL } from "./edge-copilot";
  import JourneyCard from "@/features/journeys/JourneyCard.svelte";
  import PromptTargetPicker from "@/features/companion/prompt/PromptTargetPicker.svelte";
  import { rememberedRow, rememberRow } from "@/features/companion/cards/row";
  import TipCard from "@/features/tips/TipCard.svelte";
  import { TIPS_ROTATE_MS } from "@/features/tips/model";
  import { withViewTransition } from "@/lib/effects/view-transition";

  const { isGlitching }: { isGlitching: boolean } = $props();

  const PLACEHOLDERS = Array.from({ length: MAX_CARDS }, (_, i) => i);

  const PLACEHOLDER_SUMMARY_WIDTHS = ["100%", "94%", "62%"];

  /** Fires when the app disagrees with the stored row, as the page glitches any value replaced in place. */
  const rowGlitch = new Glitch();

  $effect(() => () => rowGlitch.stop());

  /**
   * Shown while loading so it holds its place rather than shoving the page down later. Afterwards only
   * cards keep it, since reachability is reported once above both sections.
   */
  const isVisible = $derived(
    !IS_COMPANION_REACHABLE || companion.isRowFilled || companion.state === CompanionState.LOADING
  );

  /** The grid stretches every card to the tallest, so that height is all a placeholder needs. */
  function measureRow(elList: HTMLElement) {
    const height = Math.round(Math.max(...[...elList.children].map(elCard => elCard.getBoundingClientRect().height)));
    if (height > 0) {
      rememberRow({
        width: elList.clientWidth,
        height
      });
    }
  }

  /** Applied before the first paint, so the reserved row never needs correcting. */
  function reserveRow(elList: HTMLElement) {
    const remembered = rememberedRow();
    if (remembered?.width !== elList.clientWidth) {
      return;
    }

    elList.style.setProperty("--cp-card-height", `${remembered.height}px`);
  }

  function rowSignature(row: CopilotCard[]) {
    return row.map(item => item.id).join(" ");
  }

  /**
   * Leaves the state alone: only the live read can say whether the app is reachable now. Once one has
   * answered, an empty row is the truth, and the stored one would only flash up on every retry.
   */
  async function paintRemembered() {
    const remembered = await rememberedCopilot();
    const isAwaitingFirstAnswer = companion.state === CompanionState.LOADING && !companion.isRowFilled;
    if (isAwaitingFirstAnswer) {
      companion.cards = remembered;
    }
  }

  async function loadRow({ isRotating }: { isRotating: boolean }) {
    const answer = await companion.ask({ isRotating });
    if (!answer) {
      return;
    }

    // Only the app itself answering may empty the row; failing to reach it keeps the cards.
    const isRowLost = answer.cards.length === 0 && !hasCompanionSpoken(answer.state);
    const row = isRowLost ? companion.cards : answer.cards;
    const shown = {
      ...answer,
      cards: row
    };

    // A rotation swaps rather than animates, so a card the reader is mid-sentence in does not slide.
    const isSwappedQuietly = isRotating || rowSignature(row) === rowSignature(companion.cards);
    if (isSwappedQuietly) {
      companion.show(shown);

      return;
    }

    // Swapped in place with a glitch, since nothing about the box moves and the change would go unseen.
    const isRowReplaced = companion.isRowFilled && row.length > 0;
    if (isRowReplaced) {
      companion.show(shown);
      rowGlitch.fire();

      return;
    }

    // The page changes shape, so the view transition carries it and the panel above moves with it.
    await withViewTransition(() => companion.show(shown));
  }

  $effect(() => {
    void companion.generation;

    if (!IS_COMPANION_REACHABLE) {
      return;
    }

    void paintRemembered().then(() => loadRow({ isRotating: false }));
  });

  // Only while visible: every open new tab shares one turn count, so hidden ones would walk it on too.
  $effect(() => {
    if (!IS_COMPANION_REACHABLE) {
      return;
    }

    const rotationTimer = setInterval(() => {
      // `linking` ends only once the stale worker has gone idle, and every read here would wake it
      const isRotationDue = document.visibilityState === "visible" && companion.state !== CompanionState.LINKING;
      if (!isRotationDue) {
        return;
      }

      void loadRow({ isRotating: true });
    }, TIPS_ROTATE_MS);

    return () => clearInterval(rotationTimer);
  });
</script>

{#snippet supportLink()}
  <a
    class="cyber-button cyber-button--ghost cyber-button--link"
    data-analytics={AnalyticsAction.JOURNEYS_SUPPORT_OPENED}
    href={JOURNEYS_SUPPORT_URL}
    rel="noopener noreferrer"
    target="_blank">
    {@html iconExternalLink}
    Microsoft says
  </a>
{/snippet}

{#if isVisible}
  <section style:view-transition-name="copilot" class="page-section" class:glitch={isGlitching}>
    <div class="section__head">
      <h2 class="cyber-section-title section__title">
        {@html iconBot}
        <span class="hover-glitch" data-text="Copilot">Copilot</span>
      </h2>
      <PromptTargetPicker />
    </div>

    {#if !IS_COMPANION_REACHABLE}
      <CompanionNotice action={IS_MAC ? undefined : supportLink}>
        {#if IS_MAC}
          {COMPANION_NAME} for Mac is coming soon - Microsoft Edge already maps your Journeys here
        {:else}
          Microsoft Edge maps Journeys on Windows and Mac, and caches Copilot Tips on Windows
        {/if}
      </CompanionNotice>
    {:else if companion.isRowFilled}
      <ul
        style:--cp-row-seats={MAX_CARDS}
        class="section__list"
        class:glitch={rowGlitch.isActive}
        {@attach measureRow}>
        {#each companion.cards as card (card.id)}
          <li>
            {#if card.kind === CopilotKind.JOURNEY}
              <JourneyCard journey={card.journey} />
            {:else}
              <TipCard tip={card.tip} />
            {/if}
          </li>
        {/each}
      </ul>
    {:else}
      <ul style:--cp-row-seats={MAX_CARDS} class="section__list" {@attach reserveRow} aria-hidden="true">
        {#each PLACEHOLDERS as placeholder (placeholder)}
          <li>
            <div class="section__placeholder">
              <span class="section__bar section__bar--title"></span>
              <span class="section__summary-lines">
                {#each PLACEHOLDER_SUMMARY_WIDTHS as width, i (i)}
                  <span style="--bar-width: {width};" class="section__bar section__bar--summary"></span>
                {/each}
              </span>
              <span class="section__bar section__bar--meta"></span>
              <span class="section__bar section__bar--action"></span>
            </div>
          </li>
        {/each}
      </ul>
    {/if}
  </section>
{/if}

<style>
  .section__head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 1rem;
  }

  .section__title {
    display: flex;
    gap: 0.5rem;
    align-items: center;

    :global(svg) {
      width: 22px;
      height: 22px;
    }
  }

  /* Fixed seats rather than `auto-fit`, which stretched a lone card the whole width of the page. */
  .section__list {
    display: grid;
    grid-template-columns: repeat(var(--cp-row-seats), minmax(0, 1fr));
    gap: 1rem;
  }

  @media (width < 48rem) {
    .section__list {
      grid-template-columns: 1fr;
    }
  }

  /* Mirrors CompanionCard's box and type metrics line for line, so the real cards land without a shift. */
  .section__placeholder {
    display: flex;
    flex-direction: column;
    gap: 0.625rem;
    height: var(--cp-card-height, 100%);
    padding: 0.875rem;
    border: 1px solid var(--cp-outline);
    background: var(--cp-surface);
  }

  .section__summary-lines {
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    height: 3.9375rem;
  }

  .section__bar {
    display: flex;
    align-items: center;

    &::before {
      content: "";
      width: var(--bar-width, 100%);
      height: 0.375rem;
      background: var(--cp-outline);
    }
  }

  .section__bar--title {
    --bar-width: 68%;

    height: 1.375rem;
  }

  .section__bar--summary {
    height: 1.3125rem;
  }

  .section__bar--meta {
    --bar-width: 38%;

    height: 1.125rem;
    margin-top: auto;
  }

  .section__bar--action {
    height: 2.125rem;

    &::before {
      height: 100%;
    }
  }
</style>
