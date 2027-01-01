import { formatTimestamp } from "@/features/clock/time";
import { nonEmptyTextSchema, validRecords } from "@/features/companion/model";
import { openableUrlSchema } from "@/lib/url";
import { z } from "@/lib/validation/zod";

/**
 * Edge writes fractional seconds at varying precision ("...:29.2Z"), so the parser is the check.
 * `Temporal.Instant` rejects a stamp with no zone rather than reading it as local time like
 * `Date.parse` would.
 */
const timestampSchema = z.string().transform((value, context) => {
  try {
    return Temporal.Instant.from(value).epochMilliseconds;
  } catch {
    context.addIssue("Not an instant");

    return z.NEVER;
  }
});

/** The address goes into an `href`, so the scheme is pinned: `z.url()` accepts `javascript:` too. */
const journeySourceSchema = z.object({
  title: nonEmptyTextSchema,
  url: openableUrlSchema
});

const journeyStateSchema = z.object({
  phase: nonEmptyTextSchema.optional(),
  activityStatus: nonEmptyTextSchema.optional()
});

/**
 * Fields nothing draws are still kept, because a press sends them as context - see `journeySubject`.
 * They are optional since the shape is Edge's, not a contract, so a missing one costs a line rather
 * than the card. The prompts tuple filters out the navigation and backfill cards that carry none.
 */
const journeySchema = z.object({
  id: nonEmptyTextSchema,
  title: nonEmptyTextSchema,
  enhancedTitle: nonEmptyTextSchema.optional(),
  summary: nonEmptyTextSchema.optional(),
  contextReason: nonEmptyTextSchema,
  contentTopics: z.array(nonEmptyTextSchema).optional(),
  category: nonEmptyTextSchema.optional(),
  journeyState: journeyStateSchema.optional(),
  activityTime: timestampSchema.optional(),
  buttonText: nonEmptyTextSchema,
  copilotPrompts: z.tuple([nonEmptyTextSchema], z.string()),
  sourceInfos: z.tuple([journeySourceSchema], journeySourceSchema),
  validStartTime: timestampSchema,
  validEndTime: timestampSchema
});

export type Journey = z.infer<typeof journeySchema>;

/**
 * Kept in stored order, not sorted by `rankScore`: measured with three live journeys scoring 60.94,
 * 65.33 and 60.57, Edge showed them in exactly that order.
 */
export function parseJourneys(raw: unknown) {
  return validRecords({
    raw,
    schema: journeySchema
  });
}

/** Apart from the parsing, because an open page deals the journeys it holds again long after they were read. */
export function currentJourneys(journeys: Journey[]) {
  const nowMs = Temporal.Now.instant().epochMilliseconds;

  return journeys.filter(journey => journey.validStartTime <= nowMs && nowMs < journey.validEndTime);
}

/** Edge's card shows `enhancedTitle`; `title` is only the short name it files the record under. */
export function journeyHeadline(card: Journey) {
  return card.enhancedTitle ?? card.title;
}

function stageOf(card: Journey) {
  return [card.journeyState?.phase, card.journeyState?.activityStatus].filter(Boolean).join(", ");
}

/**
 * Inside Edge, Copilot is handed the journey itself; from here a destination gets only the prompt, so
 * every field about the reader goes with it. Page text stays out: Edge keeps it encrypted to the
 * browser, so the addresses go instead.
 */
export function journeySubject(card: Journey) {
  const facts = [
    ["Journey", journeyHeadline(card)],
    ["Why it came up", card.contextReason],
    ["In short", card.summary],
    ["Topics", card.contentTopics?.join(", ")],
    ["Area", card.category],
    ["Stage", stageOf(card)],
    ["Last active", card.activityTime === undefined ? "" : formatTimestamp(card.activityTime)]
  ];

  return {
    facts: facts.filter(([, value]) => value).map(([label, value]) => `${label}: ${value}`),
    pages: card.sourceInfos
  };
}
