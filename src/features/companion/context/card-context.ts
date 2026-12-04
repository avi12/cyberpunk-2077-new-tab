import { hasAccess } from "@/lib/permissions";

import { SUBJECT_HEADING, subjectLines } from "./card-subject";
import type { CardSubject } from "./card-subject";
import { blockWithinBudget, describeEntry } from "./entry-lines";
import { keywordsOf } from "./keywords";
import { rankedPages } from "./pages";
import { CONTEXT_ACCESS, CONTEXT_HEADINGS, contextFor, TipContext } from "./tip-context";

/**
 * Stands in for the open tabs Copilot inside Edge is handed with every question, since every
 * destination here is outside the browser. Only addresses are sent, never page text: reading a page
 * would need a wildcard host permission, which this extension never asks for. The tabs or history
 * permission is asked for only when a card is pressed, and refusing still sends the prompt.
 *
 * A journey needs none of that: Edge names the pages its card was built from.
 */

const CONTEXT_SEPARATOR = "\n\n";

/** Matches Edge's own resolver. A journey's own pages are not capped, as Edge's card carries all of them. */
const MAX_ENTRIES = 10;

/** Silences a repeated refusal for the rest of this page; a new tab asks again. */
let isWorthAsking = true;

function contextRoomFor({ prompt, budget }: { prompt: string; budget: number }) {
  return budget - prompt.length - CONTEXT_SEPARATOR.length;
}

/**
 * Returned rather than requested, because a press only gets one dialog and the caller may have a site
 * to ask for too.
 */
export function cardContextAccessFor({
  title,
  prompt,
  budget,
  subject
}: {
  title: string;
  prompt: string;
  budget: number;
  subject: CardSubject | null;
}) {
  const isRoomForContext =
    contextRoomFor({
      prompt,
      budget
    }) > 0;
  const isWorthAskingFor = isWorthAsking && subject === null;
  if (!isWorthAskingFor || !isRoomForContext) {
    return null;
  }

  return CONTEXT_ACCESS[
    contextFor({
      title,
      prompt
    })
  ];
}

async function contextBlock({
  title,
  prompt,
  subject,
  budget
}: {
  title: string;
  prompt: string;
  subject: CardSubject | null;
  budget: number;
}) {
  if (subject) {
    return blockWithinBudget({
      heading: SUBJECT_HEADING,
      lines: await subjectLines(subject),
      budget
    });
  }

  const context = contextFor({
    title,
    prompt
  });
  const isListingHeld = await hasAccess(CONTEXT_ACCESS[context]);
  if (!isListingHeld) {
    isWorthAsking = false;

    return "";
  }

  const pages = await rankedPages({
    context,
    keywords: keywordsOf(`${title} ${prompt}`)
  });
  const isCounted = context === TipContext.FOLLOWED_TOPICS;

  return blockWithinBudget({
    heading: CONTEXT_HEADINGS[context],
    lines: pages.slice(0, MAX_ENTRIES).map(page =>
      describeEntry({
        title: page.title,
        url: page.url,
        note: isCounted ? ` - visited ${page.visits} times` : ""
      })
    ),
    budget
  });
}

/**
 * Read at press time, since tabs open and close while a new tab sits there. `budget` covers the whole
 * finished prompt and comes from the caller, since only the carrier knows it - an address holds far
 * less than a site's own box. Anything that fails returns the prompt untouched.
 */
export async function withCardContext({
  title,
  prompt,
  budget,
  subject
}: {
  title: string;
  prompt: string;
  budget: number;
  subject: CardSubject | null;
}) {
  const room = contextRoomFor({
    prompt,
    budget
  });
  if (room <= 0) {
    return prompt;
  }

  const block = await contextBlock({
    title,
    prompt,
    subject,
    budget: room
  });
  if (!block) {
    return prompt;
  }

  return `${block}${CONTEXT_SEPARATOR}${prompt}`;
}
