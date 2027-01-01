import iconLightbulb from "@/assets/icons/status/lightbulb.svg?raw";
import iconClock from "@/assets/icons/widgets/clock.svg?raw";
import type { CompanionRead } from "@/features/companion/bridge";
import {
  CompanionState,
  CompanionUnreachable,
  MAX_CARDS,
  readCompanion,
  rememberedCompanion
} from "@/features/companion/bridge";
import type { Journey } from "@/features/journeys/model";
import { currentJourneys, parseJourneys } from "@/features/journeys/model";
import { readTips, rememberedTips } from "@/features/tips/bridge";
import type { Tip } from "@/features/tips/model";
import { z } from "@/lib/validation/zod";
import { CompanionRequest } from "@/shared/companion-protocol";
import { createGuard } from "@/shared/guard";

/**
 * Journeys and tips share one row, as in Edge, but are read apart: a journey goes stale in an hour,
 * while the day's tips hold until midnight.
 */

export enum CopilotKind {
  JOURNEY = "journey",
  TIP = "tip"
}

export const COPILOT_KINDS = {
  [CopilotKind.JOURNEY]: {
    label: "Journeys",
    icon: iconClock
  },
  [CopilotKind.TIP]: {
    label: "Tips",
    icon: iconLightbulb
  }
} as const;

function cardsOf<TItem>(read: PromiseSettledResult<CompanionRead<TItem>>) {
  return read.status === "fulfilled" ? read.value.cards : [];
}

const isCompanionUnreachable = createGuard(z.instanceof(CompanionUnreachable));

function stateOf(read: PromiseSettledResult<CompanionRead<unknown>>) {
  if (read.status === "fulfilled") {
    return read.value.state;
  }

  if (isCompanionUnreachable(read.reason)) {
    return read.reason.state;
  }

  return CompanionState.COMPANION_OFFLINE;
}

/**
 * Journeys first and tips in the seats they leave, as Edge's own row does. The ids come from two
 * different Microsoft catalogues, so the kind keeps them apart.
 */
function dealRow({ journeys, tips }: { journeys: Journey[]; tips: Tip[] }) {
  return [
    ...currentJourneys(journeys).map(journey => ({
      id: `${CopilotKind.JOURNEY}:${journey.id}`,
      kind: CopilotKind.JOURNEY as const,
      journey
    })),
    ...tips.map(tip => ({
      id: `${CopilotKind.TIP}:${tip.id}`,
      kind: CopilotKind.TIP as const,
      tip
    }))
  ].slice(0, MAX_CARDS);
}

export type CopilotCard = ReturnType<typeof dealRow>[number];

/** Least to most worth saying, for when the two reads disagree. */
const STATE_ORDER = [
  // Quieter than connected, so it only shows when both families found nothing - otherwise a row of
  // journeys would sit under a request to switch journeys on.
  CompanionState.EDGE_HAS_NOTHING,
  CompanionState.CONNECTED,
  CompanionState.COMPANION_OFFLINE,
  CompanionState.COMPANION_NOT_RUNNING,
  CompanionState.LINKING,
  CompanionState.PERMISSION_NEEDED,
  CompanionState.SETUP_NEEDED
];

function louderState({ first, second }: { first: CompanionState; second: CompanionState }) {
  return STATE_ORDER.indexOf(first) > STATE_ORDER.indexOf(second) ? first : second;
}

const JOURNEY_FAMILY = {
  request: CompanionRequest.JOURNEYS,
  parse: parseJourneys
};

/**
 * A failed read is reported even under a full row: tips are cached for a day, so a cut-off app first
 * shows only as journeys quietly turning into tips.
 *
 * Journeys already held are dealt again rather than read, since each read copies a database of tens of
 * megabytes. They say nothing about the app, so if the tips cannot reach it, neither family did.
 */
export async function readCopilot(heldJourneys: CompanionRead<Journey> | null) {
  const [journeys, tips] = await Promise.allSettled([heldJourneys ?? readCompanion(JOURNEY_FAMILY), readTips()]);
  const isAppLost = heldJourneys !== null && tips.status === "rejected";
  const journeysRead = isAppLost ? tips : journeys;
  const isFresh = heldJourneys === null && journeys.status === "fulfilled";

  return {
    state: louderState({
      first: stateOf(journeysRead),
      second: stateOf(tips)
    }),
    cards: dealRow({
      journeys: cardsOf(journeysRead),
      tips: cardsOf(tips)
    }),
    freshJourneys: isFresh ? journeys.value : null
  };
}

/**
 * Dealt by the same rule as a live read, since the section treats any difference between the two as
 * news.
 */
export async function rememberedCopilot() {
  const [journeys, tips] = await Promise.all([rememberedCompanion(JOURNEY_FAMILY), rememberedTips()]);

  return dealRow({
    journeys,
    tips
  });
}
