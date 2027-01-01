import { nonEmptyTextSchema, validRecords } from "@/features/companion/model";
import { openableUrlSchema } from "@/lib/url";
import { z } from "@/lib/validation/zod";

export const MIN_ITEMS = 1;
export const MAX_ITEMS = 50;
export const DEFAULT_MAX_ITEMS = 10;

/** Storage and imported settings files never went through the spinner's bounds. */
const maxItemsSchema = z.number().int().min(MIN_ITEMS).max(MAX_ITEMS).catch(DEFAULT_MAX_ITEMS);

export function readMaxItems(stored: number | undefined) {
  return maxItemsSchema.parse(stored);
}

export function readFeedUrl(stored: string | undefined) {
  return openableUrlSchema.catch("").parse(stored);
}

const feedItemSchema = z.object({
  title: nonEmptyTextSchema,
  link: openableUrlSchema
});

function trimmedText(element: Element | null) {
  return element?.textContent?.trim();
}

/**
 * Null only for a document that is not XML ("Feed Error"); a malformed story is dropped instead.
 * Reads RSS `item`s only - Atom's `entry` is not supported.
 */
export function parseFeed(xml: string) {
  const feed = new DOMParser().parseFromString(xml, "text/xml");
  if (feed.querySelector("parsererror")) {
    return null;
  }

  const items = validRecords({
    raw: Array.from(feed.querySelectorAll("item"), item => ({
      title: trimmedText(item.querySelector("title")),
      link: trimmedText(item.querySelector("link"))
    })),
    schema: feedItemSchema
  });

  // The list is keyed by link
  return items.filter((item, i) => i === items.findIndex(other => other.link === item.link)).slice(0, MAX_ITEMS);
}
