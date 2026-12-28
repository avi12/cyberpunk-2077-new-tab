<script lang="ts">
  import { AnalyticsAction } from "@/lib/analytics/definitions";
  import CompanionCard from "@/features/companion/cards/CompanionCard.svelte";
  import { journeyHeadline, journeySubject } from "./model";
  import { CopilotKind } from "@/features/companion/copilot/copilot";
  import iconExternalLink from "@/assets/icons/edit/external-link.svg?raw";
  import { hostOf } from "@/features/netlinks/link";
  import type { Journey } from "./model";

  const { journey }: { journey: Journey } = $props();

  const onePagePerHost = $derived(
    journey.sourceInfos
      .map(({ url }) => ({
        host: hostOf(url),
        url
      }))
      .filter(({ host }, i, trail) => host && i === trail.findIndex(step => step.host === host))
  );
</script>

<!-- No summary, matching Edge's own card, which also sends the first prompt when clicked. The links show one page per host, but `subject` sends every page -->
<CompanionCard
  actionLabel={journey.buttonText}
  hint={journey.contextReason}
  kind={CopilotKind.JOURNEY}
  prompt={journey.copilotPrompts[0]}
  subject={journeySubject(journey)}
  title={journeyHeadline(journey)}>
  {#snippet meta()}
    {#each onePagePerHost as source (source.host)}
      <li>
        <a class="source" data-analytics={AnalyticsAction.JOURNEY_SOURCE_OPENED} href={source.url} rel="noopener noreferrer" target="_blank">
          {@html iconExternalLink}
          {source.host}
        </a>
      </li>
    {/each}
  {/snippet}
</CompanionCard>

<style>
  .source {
    display: flex;
    gap: 0.3125rem;
    align-items: center;
    color: var(--cp-text-dim);
    transition: color 200ms;

    :global(svg) {
      width: 12px;
      height: 12px;
    }

    &:hover {
      color: var(--cp-primary);
    }
  }
</style>
