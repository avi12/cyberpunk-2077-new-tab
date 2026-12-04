<script lang="ts">
  import type { AnalyticsAction } from "@/lib/analytics/definitions";

  const { analytics, icon, label, isActive, isEnabled, isPulsing = false, onclick }: {
    analytics: AnalyticsAction;
    icon: string;
    label: string;
    isActive: boolean;
    isEnabled: boolean;
    isPulsing?: boolean;
    onclick: () => void;
  } = $props();
</script>

<button
  class="location__sync"
  class:is-active={isActive}
  class:is-dimmed={!isActive}
  aria-pressed={isActive}
  data-analytics={analytics}
  disabled={!isEnabled}
  {onclick}
  onfocusin={event => event.stopPropagation()}
  type="button">
  <span class="location__sync-icon" class:pulse={isPulsing}>{@html icon}</span>
  {label}
</button>

<style>
  .is-dimmed {
    opacity: 0.55;
    transition: opacity 200ms;

    &:hover,
    &:focus-within {
      opacity: 1;
    }
  }

  .location__sync {
    display: flex;
    gap: 0.5rem;
    justify-content: center;
    align-items: center;
    width: 100%;
    padding: 0.5rem;
    border: 1px solid var(--cp-primary);
    color: var(--cp-primary);
    font-family: var(--cp-mono);
    font-size: 0.75rem;
    line-height: 1rem;
    text-transform: uppercase;
    transition: border-color 200ms, background-color 200ms, color 200ms;

    :global(svg) {
      width: 16px;
      height: 16px;
    }

    .location__sync-icon {
      display: flex;
    }

    &:hover {
      border-color: var(--cp-primary-hover);
      background: var(--cp-surface-2);
      color: var(--cp-primary-hover);
    }

    &.is-active {
      border-color: var(--cp-accent);
      background: var(--cp-accent);
      color: var(--cp-on-accent);

      &:hover {
        border-color: var(--cp-accent-hi);
        background: var(--cp-accent-hi);
      }
    }
  }
</style>
