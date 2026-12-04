import { hasAccess } from "@/lib/permissions";

import { describeEntry } from "./entry-lines";
import { openTabs } from "./pages";
import { CONTEXT_ACCESS, TipContext } from "./tip-context";

export interface CardSubject {
  facts: string[];
  pages: {
    title: string;
    url: string;
  }[];
}

/** Everything under it is Edge's own words, quoted rather than reworded. */
export const SUBJECT_HEADING =
  "Here is everything my browser has on this, and the pages it came from. Open any of them you need, then answer the question below.";

const OPEN_NOW_NOTE = " - open in a tab right now";

/**
 * Facts come first so they survive the budget cut. The tab listing is only read if already held: a
 * press gets one dialog, and it is not worth spending on the open-now mark.
 */
export async function subjectLines(subject: CardSubject) {
  const isListingHeld = await hasAccess(CONTEXT_ACCESS[TipContext.OPEN_TABS]);
  const openNow = isListingHeld ? new Set((await openTabs()).map(tab => tab.url)) : new Set<string>();

  return [
    ...subject.facts,
    ...subject.pages.map(page =>
      describeEntry({
        title: page.title,
        url: page.url,
        note: openNow.has(page.url) ? OPEN_NOW_NOTE : ""
      })
    )
  ];
}
