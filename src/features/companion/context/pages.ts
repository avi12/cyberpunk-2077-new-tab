import { openableUrlSchema } from "@/lib/url";
import { z } from "@/lib/validation/zod";
import { createGuard } from "@/lib/validation/zod-guard";

import { relevanceOf } from "./keywords";
import { TipContext } from "./tip-context";

const RECENT_DAYS = 7;

const HISTORY_SEARCH_LIMIT = 200;

const FOLLOWED_MINIMUM_VISITS = 2;

/** Search results leak the query in the address and hold nothing worth reading, and sign-in pages neither. */
const NOT_READING_URL_PATTERN = /[?&](q|query|search_query)=|\/search\b|\/login\b|\/signin\b|\/sign-in\b/i;

interface VisitedPage {
  title: string;
  url: string;
  visits: number;
}

const worthSendingSchema = z.object({
  url: openableUrlSchema.refine(url => !NOT_READING_URL_PATTERN.test(url)),
  title: z.string().trim().min(1)
});

const isWorthSending = createGuard(worthSendingSchema);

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

function deduplicatedByUrl(pages: VisitedPage[]) {
  const byUrl = new Map<string, VisitedPage>();
  for (const page of pages) {
    if (!byUrl.has(page.url)) {
      byUrl.set(page.url, page);
    }
  }

  return [...byUrl.values()];
}

/**
 * `history.search` answers most recent first, which suits reading but not following. Relevance then
 * lifts what the prompt names to the front, with the index keeping that order among equals.
 */
export async function rankedPages({ context, keywords }: { context: TipContext; keywords: Set<string> }) {
  const found =
    context === TipContext.OPEN_TABS
      ? (await openTabs()).filter(isWorthSending)
      : (await visitedPages()).filter(isWorthSending);

  const ordered =
    context === TipContext.FOLLOWED_TOPICS
      ? found
          .filter(page => page.visits >= FOLLOWED_MINIMUM_VISITS)
          .sort((first, second) => second.visits - first.visits)
      : found;

  return deduplicatedByUrl(ordered)
    .map((entry, i) => ({
      entry,
      i,
      relevance: relevanceOf({
        text: `${entry.title} ${entry.url}`,
        keywords
      })
    }))
    .sort((first, second) => second.relevance - first.relevance || first.i - second.i)
    .map(ranked => ranked.entry);
}
