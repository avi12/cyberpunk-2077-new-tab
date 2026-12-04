<script lang="ts">
  import { AnalyticsAction } from "@/lib/analytics/definitions";
  import iconBot from "@/assets/icons/work/bot.svg?raw";
  import CardSection from "@/features/companion/cards/CardSection.svelte";
  import { COMPANION_NAME } from "@/features/companion/bridge";
  import CompanionNotice from "@/features/companion/setup/CompanionNotice.svelte";
  import type { CopilotCard } from "./copilot";
  import { CopilotKind, readCopilot, rememberedCopilot } from "./copilot";
  import iconExternalLink from "@/assets/icons/edit/external-link.svg?raw";
  import PromptTargetPicker from "@/features/companion/prompt/PromptTargetPicker.svelte";
  import { IS_COMPANION_REACHABLE } from "@/features/companion/setup/platform";
  import JourneyCard from "@/features/journeys/JourneyCard.svelte";
  import { JOURNEYS_AVAILABILITY, JOURNEYS_SUPPORT_URL, JourneysAvailability } from "@/features/journeys/platform";
  import TipCard from "@/features/tips/TipCard.svelte";
  import { TIPS_ROTATE_MS } from "@/features/tips/model";

  const { isGlitching = false }: { isGlitching?: boolean } = $props();

  const SECTION_ID = "copilot";
  const TITLE = "Copilot";
</script>

<CardSection
  id={SECTION_ID}
  {action}
  card={copilotCard}
  icon={iconBot}
  isCompanionReadable={IS_COMPANION_REACHABLE}
  {isGlitching}
  read={readCopilot}
  readRemembered={rememberedCopilot}
  rotateMs={TIPS_ROTATE_MS}
  title={TITLE}
  {unavailable} />

{#snippet action()}
  <PromptTargetPicker />
{/snippet}

{#snippet copilotCard(card: CopilotCard)}
  {#if card.kind === CopilotKind.JOURNEY}
    <JourneyCard journey={card.journey} />
  {:else}
    <TipCard tip={card.tip} />
  {/if}
{/snippet}

{#snippet unavailable()}
  {#if JOURNEYS_AVAILABILITY === JourneysAvailability.COMING_SOON}
    <CompanionNotice>
      {COMPANION_NAME} for Mac is coming soon - Microsoft Edge already maps your Journeys here
    </CompanionNotice>
  {:else}
    <CompanionNotice>
      Microsoft Edge maps Journeys on Windows and Mac, and caches Copilot Tips on Windows
      {#snippet action()}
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
    </CompanionNotice>
  {/if}
{/snippet}
