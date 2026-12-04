<script lang="ts">
  import type { AnalyticsAction } from "@/lib/analytics/definitions";

  const { analytics, icon, label, onclick }: {
    analytics: AnalyticsAction;
    icon: string;
    label: string;
    onclick: () => void;
  } = $props();
</script>

<button class="dashed-button cyber-glass" data-analytics={analytics} {onclick} type="button">
  {@html icon}
  {label}
</button>

<style>
  .dashed-button {
    display: flex;
    flex: 1 1 14rem;
    gap: 0.5rem;
    justify-content: center;
    align-items: center;
    width: 100%;
    padding: 0.75rem;
    border: 2px dashed var(--cp-secondary);
    color: var(--cp-secondary);
    font-family: var(--cp-mono);

    &:is(:hover, :focus-visible) {
      background: color-mix(in sRGB, var(--cp-surface-2) 88%, transparent);
    }

    :global(svg) {
      width: 20px;
      height: 20px;
    }
  }
</style>
