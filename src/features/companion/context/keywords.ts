/** Plain verbs stay in even though only titles are weighed, or a title holding "have" would outrank the rest. */
const EMPTY_WORDS = new Set([
  "about",
  "across",
  "also",
  "based",
  "been",
  "best",
  "better",
  "browsing",
  "compare",
  "could",
  "create",
  "does",
  "each",
  "even",
  "ever",
  "find",
  "from",
  "give",
  "have",
  "help",
  "here",
  "into",
  "just",
  "like",
  "make",
  "many",
  "more",
  "most",
  "much",
  "must",
  "need",
  "only",
  "open",
  "other",
  "over",
  "page",
  "pages",
  "recent",
  "same",
  "show",
  "site",
  "sites",
  "some",
  "suggest",
  "tabs",
  "tell",
  "than",
  "that",
  "them",
  "then",
  "these",
  "they",
  "this",
  "time",
  "very",
  "well",
  "were",
  "what",
  "when",
  "which",
  "will",
  "with",
  "would",
  "your"
]);

/** Shorter words say nothing about the subject. */
const WORD_PATTERN = /[a-z]{4,}/g;

/** Mirrors Edge's `LiveTabResolverRequest`, which ranks the context against a `query` rather than sending it whole. */
export function keywordsOf(prompt: string) {
  const words = prompt.toLowerCase().match(WORD_PATTERN) ?? [];

  return new Set(words.filter(word => !EMPTY_WORDS.has(word)));
}

export function relevanceOf({ text, keywords }: { text: string; keywords: Set<string> }) {
  const wording = text.toLowerCase();

  return [...keywords].filter(keyword => wording.includes(keyword)).length;
}
