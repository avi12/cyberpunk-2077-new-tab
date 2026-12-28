<script lang="ts">
  import { formatDate, formatTime, localeHourCycle } from "./time";
  import { AnalyticsAction } from "@/lib/analytics/definitions";
  import { Glitch, GLITCH_LONG_MS } from "@/lib/effects/glitch.svelte";
  import { HourCycle } from "@/lib/storage/schema";
  import { settings } from "@/lib/storage/settings.svelte";

  const {
    showTime,
    showDate,
    glitchingTime,
    glitchingDate
  }: {
    showTime: boolean;
    showDate: boolean;
    glitchingTime: boolean;
    glitchingDate: boolean;
  } = $props();

  const TICK_MS = 1000;

  const glitch = new Glitch();

  const hourCycle = $derived(settings.hourCycle.current ?? localeHourCycle());
  const isTwelveHour = $derived(hourCycle === HourCycle.HOUR12);

  let now = $state.raw(Temporal.Now.plainDateTimeISO());
  const time = $derived(
    formatTime({
      dateTime: now,
      hourCycle
    })
  );
  const date = $derived(formatDate(now));
  const isGlitching = $derived(glitch.isActive || glitchingTime);

  /**
   * The glitch fires from the tick that changes the reading: a separate timer would land mid-minute
   * and read as the clock running late.
   */
  $effect(() => {
    const tick = setInterval(() => {
      const previousTime = time;
      now = Temporal.Now.plainDateTimeISO();

      if (time !== previousTime) {
        glitch.fire({ durationMs: GLITCH_LONG_MS });
      }
    }, TICK_MS);

    return () => {
      clearInterval(tick);
      glitch.stop();
    };
  });

  function flipHourCycle() {
    glitch.fire({ durationMs: GLITCH_LONG_MS });
    settings.hourCycle.current = isTwelveHour ? HourCycle.HOUR24 : HourCycle.HOUR12;
  }
</script>

<div class="clock">
  {#if showTime}
    {@const hourCycleHint = isTwelveHour ? "Switch to 24-hour" : "Switch to 12-hour"}
    <p class="clock__time">
      <button
        class="clock__toggle"
        aria-label={hourCycleHint}
        data-analytics={AnalyticsAction.HOUR_CYCLE_FLIPPED}
        data-tooltip={hourCycleHint}
        onclick={flipHourCycle}
        type="button">
        <span class="clock__reading hover-glitch" class:glitch={isGlitching} data-text={time}>
          <!-- A machine format, so it stays 24-hour whatever the locale reads like -->
          <time datetime={now.toPlainTime().toString({ smallestUnit: "minute" })}>{time}</time>
          {#if isGlitching}
            <span class="clock__ghost clock__ghost--a glitch-1" aria-hidden="true">{time}</span>
            <span class="clock__ghost clock__ghost--b glitch-2" aria-hidden="true">{time}</span>
          {/if}
        </span>
      </button>
    </p>
  {/if}
  {#if showDate}
    <p class="clock__date hover-glitch" class:glitch={glitchingDate} data-text={date}>
      <time datetime={now.toPlainDate().toString()}>{date}</time>
    </p>
  {/if}
</div>

<style>
  .clock {
    display: flex;
    flex-direction: column;
    align-items: center;
    margin-bottom: 1.5rem;
  }

  /*
   * Time and date get their own view-transition names: under one name, hiding the date squeezed the
   * old snapshot into the smaller box and the time was painted twice, cross-faded over itself
   * (measured in Edge). `view-transition-name` is not a containing block for the `fixed` hint inside,
   * verified on both engines.
   */
  .clock__time {
    color: var(--cp-primary);
    font-family: var(--cp-mono);
    font-weight: 700;
    font-size: 3.75rem;
    line-height: 1;
    letter-spacing: 0.025em;
    view-transition-name: clock-time;

    @media (width >= 768px) {
      font-size: 6rem;
    }
  }

  /*
   * The glitch sits on the inner span, not the button: a transformed trigger becomes the containing
   * block for its own `fixed` hint, and the hint lands on the clock.
   */
  .clock__toggle {
    font-weight: inherit;
    letter-spacing: inherit;
  }

  .clock__reading {
    position: relative;
    display: inline-block;
  }

  .clock__ghost {
    position: absolute;
    inset: 0;
  }

  .clock__ghost--a {
    color: var(--cp-secondary);
  }

  .clock__ghost--b {
    color: var(--cp-accent);
  }

  .clock__date {
    margin-top: 0.5rem;
    color: var(--cp-accent);
    font-family: var(--cp-mono);
    font-size: 1.125rem;
    line-height: 1.75rem;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    view-transition-name: clock-date;

    @media (width >= 768px) {
      font-size: 1.25rem;
    }
  }
</style>
