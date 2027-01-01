import { type CompanionRead, CompanionState, NATIVE_MESSAGING } from "@/features/companion/bridge";
import { type CopilotCard, readCopilot } from "@/features/companion/copilot/copilot";
import { type Journey, parseJourneys } from "@/features/journeys/model";
import { AnalyticsEvent } from "@/lib/analytics/definitions";
import { reportQuietly } from "@/lib/analytics/report";
import { MessageType, onMessage } from "@/lib/messaging";
import { type CompanionSnapshot, journeysSnapshotItem } from "@/lib/storage/items";

/**
 * The app reports new journeys rarely, since Edge usually has the database locked, and never reports
 * that they were deleted. So held ones are read again after this long, at the cost of one copy.
 */
const HELD_JOURNEYS_MAX_AGE_MS = 10 * 60 * 1000;

type CopilotAnswer = Awaited<ReturnType<typeof readCopilot>> & { run: number };

interface HeldJourneys {
  read: CompanionRead<Journey>;
  atMs: number;
}

/** One per machine rather than per card family, since journeys and tips come through the same app. */
class Companion {
  /** Written inside the view transition that redraws the rows, so the panel moves with them. */
  state = $state(CompanionState.LOADING);

  /** Beside the state rather than in the section, which is unmounted whenever the reader switches it off. */
  cards = $state.raw<CopilotCard[]>([]);

  /**
   * Decides whether the download link is drawn, rather than `companionAnswered`: a cache outlives the app
   * that filled it, and the panel must not offer an app the row is visibly running on.
   */
  readonly isRowFilled = $derived(this.cards.length > 0);

  /** Not state: newer journeys wait for the next deal rather than redraw a row somebody is reading. */
  #journeys: HeldJourneys | null = null;

  /**
   * Reads land in the order they started, and only one older than what is on screen is dropped. Keeping
   * just the latest would let quick retries starve a slow app, and waiting would let a hung one block the rest.
   */
  #startedRun = 0;

  #landedRun = 0;

  #isLinkReported = false;

  generation = $state(0);

  refresh() {
    this.generation += 1;
  }

  /** Anything but a connected app that gave journeys is asked for both families, which then costs no copy. */
  get #heldJourneys() {
    const held = this.#journeys;
    const isStanding =
      this.state === CompanionState.CONNECTED &&
      held?.read.state === CompanionState.CONNECTED &&
      nowMs() - held.atMs < HELD_JOURNEYS_MAX_AGE_MS;

    return isStanding ? held.read : null;
  }

  holdJourneys({ raw, fetchedAtMs }: CompanionSnapshot) {
    this.#journeys = {
      read: {
        state: CompanionState.CONNECTED,
        cards: parseJourneys(raw)
      },
      atMs: fetchedAtMs
    };
  }

  /** Null when a newer read is already on screen. */
  async ask({ isRotating }: { isRotating: boolean }) {
    this.#startedRun += 1;
    const run = this.#startedRun;
    const read = await readCopilot(isRotating ? this.#heldJourneys : null);

    return this.#isOvertaken(run)
      ? null
      : {
          ...read,
          run
        };
  }

  /** Checks again, since a view transition runs this some frames after the answer came. */
  show({ run, state, cards, freshJourneys }: CopilotAnswer) {
    if (this.#isOvertaken(run)) {
      return;
    }

    this.#landedRun = run;

    if (freshJourneys) {
      this.#journeys = {
        read: freshJourneys,
        atMs: nowMs()
      };
    }

    this.state = state;
    this.cards = cards;
    this.#reportLink(state);
  }

  #isOvertaken(run: number) {
    return run < this.#landedRun;
  }

  #reportLink(state: CompanionState) {
    const isReportable = this.#isLinkReported || state === CompanionState.LOADING;
    if (isReportable) {
      return;
    }

    this.#isLinkReported = true;
    reportQuietly({ name: AnalyticsEvent.COMPANION_LINKED });
  }
}

function nowMs() {
  return Temporal.Now.instant().epochMilliseconds;
}

export const companion = new Companion();

onMessage(MessageType.COMPANION_STARTED, () => companion.refresh());

// Only held, never a reason to ask: every page's own read writes this too, so asking here would never end.
journeysSnapshotItem.watch(snapshot => {
  if (snapshot) {
    companion.holdJourneys(snapshot);
  }
});

// Listens for the grant rather than the button press, since it may also come from the browser's own
// extension settings.
browser.permissions.onAdded.addListener(permissions => {
  const isCompanionAllowed = permissions.permissions?.includes(NATIVE_MESSAGING);
  if (isCompanionAllowed) {
    companion.refresh();
  }
});
