import { openableUrlSchema } from "@/lib/url";
import { z } from "@/lib/validation/zod";
import { createGuard } from "@/shared/guard";

import { relevanceOf } from "./keywords";
import { TipContext } from "./tip-context";

const RECENT_DAYS = 7;

const HISTORY_SEARCH_LIMIT = 200;

const FOLLOWED_MINIMUM_VISITS = 2;

/** Search results leak the query in the address and hold nothing worth reading, and sign-in pages neither. */
const NOT_READING_URL_PATTERN = /[?&](q|query|search_query)=|\/search\b|\/login\b|\/signin\b|\/sign-in\b/i;

const isWorthSending = createGuard(
  z.object({
    url: openableUrlSchema.refine(url => !NOT_READING_URL_PATTERN.test(url)),
    title: z.string().trim().min(1)
  })
);

export async function openTabs() {
  const tabs = await browser.tabs.query({}).catch(() => []);

  return tabs.map(tab => ({
    title: tab.title ?? "",
    url: tab.url ?? "",
    visits: 1
  }));
}

async function visitedPages() {
  const visits = await browser.history
    .search({
      text: "",
      /* Zoned, since a week holding a clock change is not seven lots of 24 hours. */
      startTime: Temporal.Now.zonedDateTimeISO().subtract({ days: RECENT_DAYS }).epochMilliseconds,
      maxResults: HISTORY_SEARCH_LIMIT
    })
    .catch(() => []);

  return visits.map(visit => ({
    title: visit.title ?? "",
    url: visit.url ?? "",
    visits: visit.visitCount ?? 1
  }));
}

/**
 * `history.search` answers most recent first, which suits reading but not following. Relevance then
 * lifts what the prompt names to the front, the stable sort keeping that order among equals.
 */
export async function rankedPages({ context, keywords }: { context: TipContext; keywords: Set<string> }) {
  const listed = context === TipContext.OPEN_TABS ? await openTabs() : await visitedPages();
  const found = listed.filter(isWorthSending);
  const ordered =
    context === TipContext.FOLLOWED_TOPICS
      ? found
          .filter(page => page.visits >= FOLLOWED_MINIMUM_VISITS)
          .sort((first, second) => second.visits - first.visits)
      : found;

  return ordered
    .filter((page, i) => i === ordered.findIndex(other => other.url === page.url))
    .map(entry => ({
      entry,
      relevance: relevanceOf({
        text: `${entry.title} ${entry.url}`,
        keywords
      })
    }))
    .sort((first, second) => second.relevance - first.relevance)
    .map(ranked => ranked.entry);
}
