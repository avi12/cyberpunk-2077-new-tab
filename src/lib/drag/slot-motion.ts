import type { Board, Slot } from "./board";
import { LIFTED_Z_INDEX } from "./lift";

interface Position {
  left: number;
  top: number;
}

const DRAGGING_CLASS = "sortable-dragging";

const SIBLING_SLIDE_MS = 240;
const SETTLE_MS = 300;

const SLIDE_EASE = "cubic-bezier(0.2, 0, 0, 1)";
const SETTLE_EASE = "cubic-bezier(0.34, 1.35, 0.5, 1)";

export function slideTo({ slot, landing }: { slot: Slot; landing: Position }) {
  slot.element.style.translate = `${landing.left - slot.left}px ${landing.top - slot.top}px`;
}

function sizeTo({
  slot,
  landing
}: {
  slot: Slot;
  landing: {
    width: number;
    height: number;
  };
}) {
  slot.element.style.width = `${landing.width}px`;
  slot.element.style.height = `${landing.height}px`;
  // A grid item's height is `auto` until something reads it, and a transition cannot start there.
  slot.element.getBoundingClientRect();
}

export function reflow({ source, draggedId, before }: { source: Board; draggedId: string; before: number }) {
  const others = source.ids.filter(id => id !== draggedId);
  const order = [...others.slice(0, before), draggedId, ...others.slice(before)];
  for (const [position, id] of order.entries()) {
    const slot = source.slots[source.ids.indexOf(id)];
    const landing = source.slots[position];
    const isNoLanding = id === draggedId || !slot || !landing;
    if (isNoLanding) {
      continue;
    }

    slideTo({
      slot,
      landing
    });
  }
}

export function closeSource({ source, fromIndex }: { source: Board; fromIndex: number }) {
  for (const [index, slot] of source.slots.entries()) {
    const landing = source.slots[index - 1];
    const isNoLandingAfter = index <= fromIndex || !landing;
    if (isNoLandingAfter) {
      continue;
    }

    slideTo({
      slot,
      landing
    });
  }
}

export function openGap({ board, before }: { board: Board; before: number }) {
  for (const [index, slot] of board.slots.entries()) {
    const landing = index < before ? slot : (board.slots[index + 1] ?? board.spare);
    if (landing) {
      slideTo({
        slot,
        landing
      });
    }
  }
}

export function releaseBoard({ board, draggedId }: { board: Board; draggedId: string }) {
  for (const slot of board.slots) {
    if (slot.id === draggedId) {
      continue;
    }

    slot.element.style.translate = "";
  }
}

export function liftSlots({
  boards,
  draggedId,
  isReduced
}: {
  boards: Board[];
  draggedId: string;
  isReduced: boolean;
}) {
  const slide = isReduced ? "none" : `translate ${SIBLING_SLIDE_MS}ms ${SLIDE_EASE}`;
  const fade = isReduced ? "none" : `opacity ${SIBLING_SLIDE_MS}ms ${SLIDE_EASE}`;
  for (const board of boards) {
    for (const slot of board.slots) {
      const { style } = slot.element;
      if (slot.id === draggedId) {
        style.transition = "none";
        style.zIndex = LIFTED_Z_INDEX;
        slot.element.classList.add(DRAGGING_CLASS);
        continue;
      }

      style.transition = slide;
    }

    /*
     * A tile is somewhere to put a link, not somewhere to drop one, so it stands down for the
     * length of the drag - in every list, since the card can be let go over any of them. Its cell
     * stays where it is and keeps its size, which is what the appended card lands in.
     */
    if (board.spare) {
      board.spare.element.style.transition = fade;
      board.spare.element.style.opacity = "0";
    }
  }
}

export function clearSlotStyles(boards: Board[]) {
  for (const board of boards) {
    for (const slot of board.slots) {
      const { style } = slot.element;
      style.transition = "";
      style.translate = "";
      style.width = "";
      style.height = "";
      style.zIndex = "";
      slot.element.classList.remove(DRAGGING_CLASS);
    }

    if (board.spare) {
      board.spare.element.style.transition = "";
      board.spare.element.style.opacity = "";
    }
  }
}

export function settleSlot({
  slot,
  landing,
  isReduced,
  onSettled
}: {
  slot: Slot;
  landing: Slot;
  isReduced: boolean;
  onSettled: () => void;
}) {
  if (isReduced) {
    slideTo({
      slot,
      landing
    });
    onSettled();

    return;
  }

  /**
   * A card is as tall as the row it was lifted from, and the row it lands in is often a different
   * size - so it grows or shrinks into the slot rather than snapping to it when the order commits.
   */
  const isResizing = landing.width !== slot.width || landing.height !== slot.height;
  if (isResizing) {
    sizeTo({
      slot,
      landing: slot
    });
  }

  slot.element.style.transition = [
    `translate ${SETTLE_MS}ms ${SETTLE_EASE}`,
    `width ${SETTLE_MS}ms ${SLIDE_EASE}`,
    `height ${SETTLE_MS}ms ${SLIDE_EASE}`
  ].join(", ");
  requestAnimationFrame(() => {
    slideTo({
      slot,
      landing
    });

    if (isResizing) {
      sizeTo({
        slot,
        landing
      });
    }
  });
  setTimeout(onSettled, SETTLE_MS);
}
