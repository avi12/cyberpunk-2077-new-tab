<script lang="ts">
  import { AnalyticsAction } from "@/lib/analytics/definitions";
  import type { Task } from "@/lib/storage/schema";
  import iconClipboardList from "@/assets/icons/widgets/clipboard-list.svg?raw";
  import { GLITCH_LONG_MS } from "@/lib/effects/glitch.svelte";
  import iconPlus from "@/assets/icons/edit/plus.svg?raw";
  import iconSquare from "@/assets/icons/controls/square.svg?raw";
  import iconSquareCheck from "@/assets/icons/controls/square-check.svg?raw";
  import { configSaver, counterFormat } from "./widget.svelte";
  import type { WidgetProps } from "./widget.svelte";
  import WidgetCard from "./WidgetCard.svelte";

  const { config, onConfigChange }: WidgetProps = $props();

  const COUNTER_DIGITS = 3;
  const COUNTER_FORMAT = counterFormat(COUNTER_DIGITS);

  /** What is being typed, by gig id, until it is saved. The list itself is always the stored one, which another tab may edit. */
  let drafts = $state.raw<Record<string, string>>({});

  /** A ticked gig is already gone from storage, and is only drawn while its glitch plays. */
  let leaving = $state.raw<{
    task: Task;
    i: number;
  } | null>(null);
  let leavingTimer: ReturnType<typeof setTimeout> | undefined;
  let focusedTaskId = $state<string | null>(null);

  const tasks = $derived(draftedTasks());
  const shownTasks = $derived.by(() => {
    if (!leaving) {
      return tasks;
    }

    const { task, i } = leaving;

    return tasks.filter(({ id }) => id !== task.id).toSpliced(i, 0, task);
  });

  const saver = configSaver({ save: saveDrafts });

  $effect(() => () => clearTimeout(leavingTimer));

  function draftedTasks() {
    return (config.tasks ?? []).map(task => ({
      ...task,
      text: drafts[task.id] ?? task.text
    }));
  }

  /** Not `tasks`: the saver also flushes once the widget is switched off, when a `$derived` no longer updates. */
  function saveDrafts() {
    onConfigChange({ tasks: draftedTasks() });
    drafts = {};
  }

  function addTask() {
    onConfigChange({
      tasks: [
        ...tasks,
        {
          id: Temporal.Now.instant().epochMilliseconds.toString(),
          text: "",
          completed: false
        }
      ]
    });
  }

  function completeTask(id: string) {
    const ticked = tasks.find(task => task.id === id);
    if (!ticked) {
      return;
    }

    clearTimeout(leavingTimer);
    leaving = {
      task: ticked,
      i: tasks.indexOf(ticked)
    };
    leavingTimer = setTimeout(() => (leaving = null), GLITCH_LONG_MS);
    onConfigChange({ tasks: tasks.filter(task => task.id !== id) });
  }

  function editTask({ id, text }: {
    id: string;
    text: string;
  }) {
    drafts = {
      ...drafts,
      [id]: text
    };
    saver.queue({});
  }
</script>

<WidgetCard
  header={{
    icon: iconClipboardList,
    label: "GIGS",
    action: {
      icon: iconPlus,
      label: "Add gig",
      onAct: addTask
    }
  }}>
  {#snippet meta()}
    <output class="tasks__count">{COUNTER_FORMAT.format(shownTasks.length)}</output>
  {/snippet}

  {#if shownTasks.length === 0}
    <p class="tasks__empty">No active gigs</p>
  {:else}
    <ul class="tasks scrollbar-cyberpunk" class:task-list-glitching={leaving}>
      {#each shownTasks as task (task.id)}
        {@const isTicking = leaving?.task.id === task.id}
        <li
          class="tasks__item"
          class:is-focused={focusedTaskId === task.id}
          class:task-glitch={isTicking}>
          <button
            class="tasks__check"
            aria-label="Complete gig"
            data-analytics={AnalyticsAction.TASK_COMPLETED}
            onclick={() => completeTask(task.id)}
            type="button">
            {#if isTicking}
              {@html iconSquareCheck}
            {:else}
              {@html iconSquare}
            {/if}
          </button>
          <label class="visually-hidden" for="task-{task.id}">Gig</label>
          <textarea
            id="task-{task.id}"
            class="tasks__text scrollbar-cyberpunk"
            onblur={() => (focusedTaskId = null)}
            onfocus={() => (focusedTaskId = task.id)}
            oninput={e => editTask({
              id: task.id,
              text: e.currentTarget.value
            })}
            rows="1"
            value={task.text}></textarea>
        </li>
      {/each}
    </ul>
  {/if}
</WidgetCard>

<style>
  .tasks__count {
    color: var(--cp-primary);
    font-family: var(--cp-mono);
    font-size: 0.75rem;
    line-height: 1rem;
    letter-spacing: 0.05em;
  }

  .tasks__empty {
    padding: 1rem 0;
    color: var(--cp-text-faint);
    font-family: var(--cp-mono);
    font-style: italic;
    font-size: 0.875rem;
    line-height: 1.25rem;
    text-align: center;
  }

  .tasks {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    overflow-y: auto;
    max-height: 240px;
  }

  /* The scrollbar would jump while an item dissolves. */
  .task-list-glitching {
    scrollbar-width: none;
  }

  .tasks__item {
    display: flex;
    gap: 0.5rem;
    align-items: flex-start;
    padding: 0.5rem;
    border: 1px solid var(--cp-outline);
    background: var(--cp-surface-2);
    transition: border-color 200ms;

    &:hover,
    &.is-focused {
      border-color: var(--cp-primary);
    }

    &.is-focused {
      animation: 2000ms infinite task-pulse;
    }
  }

  .task-glitch {
    animation: 200ms infinite task-glitch;
  }

  .tasks__check {
    flex-shrink: 0;
    margin-top: 0.125rem;
    color: var(--cp-primary);
    transition: color 200ms;

    :global(svg) {
      width: 16px;
      height: 16px;
    }

    &:hover {
      color: var(--cp-primary-hover);
    }
  }

  .tasks__text {
    flex: 1;
    overflow-y: auto;
    min-height: 1rem;
    max-height: 4rem;
    border: none;
    background: transparent;
    color: var(--cp-text);
    font-family: var(--cp-mono);
    font-size: 0.875rem;
    line-height: 1.4;
    resize: none;
    field-sizing: content;
  }

  /* Deliberately unthemed: the burst always flashes the base neon triad. */
  @keyframes task-glitch {
    0% {
      border-color: #666666;
      filter: hue-rotate(0deg) brightness(1);
      scale: 1;
      translate: 0;
    }

    25% {
      border-color: var(--cp-neon-magenta);
      filter: hue-rotate(90deg) brightness(1.2);
      scale: 1.02;
      translate: -2px 2px;
    }

    50% {
      border-color: var(--cp-neon-yellow);
      filter: hue-rotate(180deg) brightness(0.8);
      scale: 0.98;
      translate: 2px -2px;
    }

    75% {
      border-color: var(--cp-neon-cyan);
      filter: hue-rotate(270deg) brightness(1.1);
      scale: 1.01;
      translate: -1px -1px;
    }

    100% {
      border-color: #666666;
      opacity: 0;
      filter: hue-rotate(0deg) brightness(1);
      scale: 1;
      translate: 0;
    }
  }

  @keyframes task-pulse {
    0% {
      border-color: var(--cp-pulse);
      box-shadow: 0 0 color-mix(in sRGB, var(--cp-pulse) 40%, transparent);
    }

    50% {
      border-color: var(--cp-pulse);
      box-shadow: 0 0 0 4px color-mix(in sRGB, var(--cp-pulse) 10%, transparent);
    }

    100% {
      border-color: var(--cp-pulse);
      box-shadow: 0 0 transparent;
    }
  }
</style>
