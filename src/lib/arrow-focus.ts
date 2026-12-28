/**
 * Arrow keys treat the stacked category grids as one field. Tab is deliberately left alone: it
 * already walks each card's own edit and delete actions in DOM order.
 *
 * Up and down are geometric rather than counted, since a half-full last row and the gap between
 * categories are both rows a column count would get wrong.
 */

import { isHtmlElement } from "@/lib/validation/dom-guards";
import { z } from "@/lib/validation/zod";
import { createGuard } from "@/shared/guard";

const LINK_SELECTOR = "a[href]";

/** Two rows are never this close, and the same row never differs by this much. */
const ROW_TOLERANCE_PX = 2;

enum ArrowKey {
  ARROW_RIGHT = "ArrowRight",
  ARROW_LEFT = "ArrowLeft",
  ARROW_UP = "ArrowUp",
  ARROW_DOWN = "ArrowDown"
}

const isArrowKey = createGuard(z.enum(ArrowKey));

const STEP_BY_KEY: Partial<Record<ArrowKey, number>> = {
  [ArrowKey.ARROW_RIGHT]: 1,
  [ArrowKey.ARROW_LEFT]: -1
};

function centerOf(box: DOMRect) {
  return box.left + box.width / 2;
}

function adjacentRow({ links, origin, isDown }: { links: HTMLElement[]; origin: DOMRect; isDown: boolean }) {
  function facingEdge(link: HTMLElement) {
    const box = link.getBoundingClientRect();

    return isDown ? box.top : box.bottom;
  }

  const beyond = links.filter(link =>
    isDown ? facingEdge(link) > origin.bottom - ROW_TOLERANCE_PX : facingEdge(link) < origin.top + ROW_TOLERANCE_PX
  );
  const edges = beyond.map(facingEdge);
  const nearestEdge = isDown ? Math.min(...edges) : Math.max(...edges);

  return beyond.filter((link, index) => Math.abs((edges[index] ?? 0) - nearestEdge) < ROW_TOLERANCE_PX);
}

function closestInColumn({ row, origin }: { row: HTMLElement[]; origin: DOMRect }) {
  function distance(link: HTMLElement) {
    return Math.abs(centerOf(link.getBoundingClientRect()) - centerOf(origin));
  }

  return row.toSorted((first, second) => distance(first) - distance(second))[0];
}

function nextLink({ key, links, current }: { key: ArrowKey; links: HTMLElement[]; current: HTMLElement }) {
  const step = STEP_BY_KEY[key];
  if (step) {
    return links[links.indexOf(current) + step];
  }

  const origin = current.getBoundingClientRect();

  return closestInColumn({
    row: adjacentRow({
      links,
      origin,
      isDown: key === ArrowKey.ARROW_DOWN
    }),
    origin
  });
}

export function arrowFocus(node: HTMLElement) {
  function onKeyDown(event: KeyboardEvent) {
    const isModifierHeld = event.altKey || event.ctrlKey || event.metaKey || event.shiftKey;
    const isNotArrowNavigation = isModifierHeld || !isArrowKey(event.key);
    if (isNotArrowNavigation) {
      return;
    }

    const links = [...node.querySelectorAll<HTMLElement>(LINK_SELECTOR)];
    const current = document.activeElement;
    const isUnlistedLink = !isHtmlElement(current) || !links.includes(current);
    if (isUnlistedLink) {
      return;
    }

    const next = nextLink({
      key: event.key,
      links,
      current
    });
    if (!next) {
      return;
    }

    // Only once a link has actually been found, so an arrow at the edge still scrolls the page.
    event.preventDefault();
    next.focus();
  }

  node.addEventListener("keydown", onKeyDown);

  return () => node.removeEventListener("keydown", onKeyDown);
}
