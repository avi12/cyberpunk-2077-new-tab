import type { AccessRequest } from "@/lib/permissions";

export enum TipContext {
  OPEN_TABS = "openTabs",
  RECENT_READING = "recentReading",
  FOLLOWED_TOPICS = "followedTopics"
}

/** Edge ships no field for this. Order matters: a tip naming several gets the narrowest one. */
const CONTEXT_PHRASES: [TipContext, string[]][] = [
  [
    TipContext.OPEN_TABS,
    [
      "my tab",
      "open tab",
      "another tab",
      "in my tabs",
      "across my tabs",
      "from my tabs",
      "i have opened",
      "i've opened"
    ]
  ],
  [
    TipContext.FOLLOWED_TOPICS,
    ["topics i", "ideas i", "i follow", "i have been exploring", "i have explored", "sites i"]
  ],
  [
    TipContext.RECENT_READING,
    [
      "my browsing",
      "browsing activity",
      "my browser",
      "my history",
      "recently visited",
      "my recent",
      "i recently",
      "recently read",
      "i have been reading",
      "i've visited",
      "pages i",
      "articles i"
    ]
  ]
];

export const CONTEXT_ACCESS: Record<TipContext, AccessRequest> = {
  [TipContext.OPEN_TABS]: {
    permissions: ["tabs"]
  },
  [TipContext.RECENT_READING]: {
    permissions: ["history"]
  },
  [TipContext.FOLLOWED_TOPICS]: {
    permissions: ["history"]
  }
};

/** Each says the addresses can be opened, or a provider answers from the titles alone. */
export const CONTEXT_HEADINGS: Record<TipContext, string> = {
  [TipContext.OPEN_TABS]:
    "Here are the tabs I have open right now. Open any of them you need, then answer the question below.",
  [TipContext.RECENT_READING]:
    "Here is what I have been reading, most recent first. Open any of them you need, then answer the question below.",
  [TipContext.FOLLOWED_TOPICS]:
    "Here is what I keep coming back to, with how many times I have visited each. Open any of them you need, then answer the question below."
};

/** Edge's resolver is the live tab one, so the tabs are the likeliest subject. */
const DEFAULT_CONTEXT = TipContext.OPEN_TABS;

/**
 * The title counts as much as the prompt, because Microsoft's copy disagrees with itself: "Suggest a
 * project from my tabs" sends "...based on my recent browsing". `openTabs` being first makes the
 * title's promise win.
 */
function namedContextFor({ title, prompt }: { title: string; prompt: string }) {
  const wording = `${title} ${prompt}`.toLowerCase();
  for (const [context, phrases] of CONTEXT_PHRASES) {
    if (phrases.some(phrase => wording.includes(phrase))) {
      return context;
    }
  }

  return null;
}

export function contextFor({ title, prompt }: { title: string; prompt: string }) {
  return (
    namedContextFor({
      title,
      prompt
    }) ?? DEFAULT_CONTEXT
  );
}
