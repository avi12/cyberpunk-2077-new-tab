<script lang="ts">
  import { AnalyticsAction } from "@/lib/analytics/definitions";
  import { motionDuration } from "@/lib/effects/motion";
  import type { Widget, WidgetConfig } from "@/lib/storage/schema";
  import { WidgetType } from "@/lib/storage/schema";
  import type { Component } from "svelte";
  import iconGrip from "@/assets/icons/controls/grip.svg?raw";
  import RssWidget from "./RssWidget.svelte";
  import ScratchPadWidget from "./ScratchPadWidget.svelte";
  import { settings } from "@/lib/storage/settings.svelte";
  import { slide } from "svelte/transition";
  import iconSettings from "@/assets/icons/panels/settings.svg?raw";
  import { cubicOut } from "svelte/easing";
  import { sortable } from "@/lib/drag/sortable.svelte";
  import { withViewTransition } from "@/lib/effects/view-transition";
  import TaskListWidget from "./TaskListWidget.svelte";
  import WeatherWidget from "@/features/weather/WeatherWidget.svelte";
  import type { WidgetProps } from "./widget.svelte";

  const WIDGETS: Record<WidgetType, {
    label: string;
    view: Component<WidgetProps>;
  }> = {
    [WidgetType.WEATHER]: {
      label: "Weather",
      view: WeatherWidget
    },
    [WidgetType.SCRATCH_PAD]: {
      label: "Scratch Pad",
      view: ScratchPadWidget
    },
    [WidgetType.TASK_LIST]: {
      label: "Gigs",
      view: TaskListWidget
    },
    [WidgetType.RSS]: {
      label: "RSS Feed",
      view: RssWidget
    }
  };

  const REVEAL_MS = 180;

  let isEditing = $state(false);

  const ordered = $derived(
    settings.widgetOrder.current
      .map(id => settings.widgets.current.find(widget => widget.id === id))
      .filter(widget => widget !== undefined)
  );
  const isAnyEnabled = $derived(settings.widgets.current.some(widget => widget.enabled));

  function updateWidget({ id, change }: {
    id: string;
    change: (widget: Widget) => Widget;
  }) {
    settings.widgets.current = settings.widgets.current.map(widget => (widget.id === id ? change(widget) : widget));
  }

  function patchConfig({ id, patch }: {
    id: string;
    patch: WidgetConfig;
  }) {
    updateWidget({
      id,
      change: widget => ({
        ...widget,
        config: {
          ...widget.config,
          ...patch
        }
      })
    });
  }
</script>

<section class="widgets">
  <header class="widgets__header">
    {#if isAnyEnabled || isEditing}
      <h2 class="widgets__title"><span class="hover-glitch" data-text="WIDGETS">WIDGETS</span></h2>
    {/if}
    <div class="widgets__controls">
      {#if isEditing}
        <button class="widgets__save" data-analytics={AnalyticsAction.WIDGETS_EDIT_FINISHED} onclick={() => withViewTransition(() => (isEditing = false))} type="button">SAVE</button>
      {:else}
        <button
          class="widgets__icon-button"
          aria-label="Widget settings"
          data-analytics={AnalyticsAction.WIDGET_SETTINGS_OPENED}
          onclick={() => withViewTransition(() => (isEditing = true))}
          type="button">
          {@html iconSettings}
        </button>
      {/if}
    </div>
  </header>

  <ul
    class="widgets__list"
    {@attach sortable(() => ({
      ids: settings.widgetOrder.current,
      disabled: !isEditing,
      handle: ".widgets__grip",
      onReorder: next => (settings.widgetOrder.current = next)
    }))}>
    <!--
      Only the card animates, growing its own height in flow so the rows below are pushed in step.
      Animating the slot instead (view transition, `flip`, translate) drags the header along or lets
      a row cross the card.
    -->
    {#each ordered as widget (widget.id)}
      {@const isShown = isEditing || widget.enabled}
      <!--
        An empty slot must not be drawn: the view transition still captures it, and Firefox animates
        a zero-box group to translate(0, 0), flinging switched-off rows to the screen corner.
      -->
      {#if isShown}
        <li
          class="widgets__slot view-item"
          class:is-disabled={!widget.enabled}
          data-sortable-id={widget.id}>
          {#if isEditing}
            <div class="widgets__row">
              <div class="widgets__row-label">
                <span class="widgets__grip">{@html iconGrip}</span>
                <span class="widgets__name">{WIDGETS[widget.type].label}</span>
              </div>
              <button
                class="widgets__toggle"
                class:is-on={widget.enabled}
                aria-pressed={widget.enabled}
                data-analytics={AnalyticsAction.WIDGET_TOGGLED}
                onclick={() => updateWidget({
                  id: widget.id,
                  change: current => ({
                    ...current,
                    enabled: !current.enabled
                  })
                })}
                type="button">
                {#if widget.enabled}
                  ON{:else}OFF{/if}
              </button>
            </div>
          {/if}

          {#if widget.enabled}
            {@const WidgetView = WIDGETS[widget.type].view}
            <div transition:slide={{ duration: motionDuration(REVEAL_MS), easing: cubicOut }}>
              <WidgetView
                config={widget.config}
                onConfigChange={patch => patchConfig({
                  id: widget.id,
                  patch
                })} />
            </div>
          {/if}
        </li>
      {/if}
    {/each}
  </ul>
</section>

<style>
  /* The gear and SAVE differ in height, so the controls are pinned to the title's line box. */
  .widgets__header {
    --widgets-header-size: 1.75rem;

    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 1rem;
  }

  .widgets__title {
    color: var(--cp-accent);
    font-family: var(--cp-mono);
    font-size: 1.125rem;
    line-height: var(--widgets-header-size);
    letter-spacing: 0.025em;
    text-transform: uppercase;
  }

  .widgets__controls {
    display: flex;
    align-items: center;
    block-size: var(--widgets-header-size);
    margin-left: auto;
  }

  .widgets__save {
    padding: 0.25rem 0.75rem;
    border: 1px solid var(--cp-primary);
    color: var(--cp-primary);
    font-family: var(--cp-mono);
    font-size: 0.875rem;
    line-height: 1.25rem;

    &:hover {
      border-color: var(--cp-primary-hover);
      color: var(--cp-primary-hover);
    }
  }

  .widgets__icon-button {
    color: var(--cp-secondary);

    :global(svg) {
      width: 20px;
      height: 20px;
    }

    &:hover {
      color: var(--cp-secondary-hi);
    }
  }

  .widgets__slot {
    margin-bottom: 1rem;
    view-transition-class: above-scan-lines;

    &.is-disabled {
      opacity: 0.5;
    }
  }

  .widgets__row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 0.5rem;
    padding: 0.5rem;
    border: 1px solid var(--cp-primary);
    background: var(--cp-surface-2);
  }

  .widgets__row-label {
    display: flex;
    gap: 0.5rem;
    align-items: center;
  }

  .widgets__grip {
    color: var(--cp-primary);

    :global(svg) {
      width: 16px;
      height: 16px;
    }
  }

  .widgets__name {
    color: var(--cp-text);
    font-family: var(--cp-mono);
    font-size: 0.875rem;
    line-height: 1.25rem;
    text-transform: uppercase;
  }

  .widgets__toggle {
    padding: 0.25rem 0.5rem;
    background: var(--cp-outline);
    color: var(--cp-text);
    font-family: var(--cp-mono);
    font-size: 0.75rem;
    line-height: 1rem;
    text-transform: uppercase;

    &:hover {
      background: var(--cp-text-faint);
    }

    &.is-on {
      background: var(--cp-secondary);
      color: var(--cp-on-accent);

      &:hover {
        background: var(--cp-secondary-hi);
      }
    }
  }
</style>
