import { tick } from "svelte";

import { withViewTransition } from "@/lib/effects/view-transition";

import { boardAt, measureGroup } from "./board";
import type { Board, Member } from "./board";
import { createLift } from "./lift";
import { insertionIndex, reorderedIds } from "./reorder";
import {
  clearSlotStyles,
  closeSource,
  liftSlots,
  openGap,
  reflow,
  releaseBoard,
  settleSlot,
  slideTo
} from "./slot-motion";

/** One drag at a time, from the lift to the order landing on the page. */
export function createDragSession({ member, isReduced }: { member: Member; isReduced: boolean }) {
  let boards: Board[] = [];
  let source: Board | null = null;
  let target: Board | null = null;
  let draggedId = "";
  let fromIndex = -1;
  let toIndex = -1;
  let isDragging = false;
  const lift = createLift();

  function snapshot() {
    const measured = measureGroup(member);
    boards = measured.boards;
    source = measured.own;
    target = measured.own;
    fromIndex = measured.own.ids.indexOf(draggedId);
    toIndex = fromIndex;

    return measured.own;
  }

  function clearStyles() {
    clearSlotStyles(boards);
    lift.lower();
  }

  function reportDrop({ from, to }: { from: Board; to: Board }) {
    if (to === from) {
      member.read().onReorder(
        reorderedIds({
          ids: from.ids,
          fromIndex,
          toIndex
        })
      );

      return;
    }

    member.read().onMove?.({
      id: draggedId,
      fromKey: from.key,
      toKey: to.key,
      toIndex
    });
  }

  /**
   * The new order and the removal of the drag's offsets are one visual change, so they are made
   * inside one view transition: a list that loses its last row would otherwise close the gap in a
   * single frame and take everything under it up with it.
   */
  async function commit(isCancelled: boolean) {
    if (isCancelled || !source || !target) {
      clearStyles();
      isDragging = false;

      return;
    }

    const from = source;
    const to = target;
    await withViewTransition(async () => {
      reportDrop({
        from,
        to
      });

      // Let the reordered list render before the inline offsets go, so the two land in one frame.
      await tick();
      clearStyles();
      // The drag is over once the order is on the page; the transition is only how it got there, and
      // a drag starting during it measures a DOM that is already in its final places.
      isDragging = false;
    });
  }

  function landingSlot(isCancelled: boolean) {
    if (!source) {
      return null;
    }

    if (isCancelled || !target) {
      return source.slots[fromIndex] ?? null;
    }

    if (target === source) {
      return source.slots[toIndex] ?? null;
    }

    return target.slots[toIndex] ?? target.spare ?? source.slots[fromIndex] ?? null;
  }

  return {
    isDragging: () => isDragging,
    begin(id: string) {
      draggedId = id;
      const own = snapshot();

      const isMissingSource = fromIndex === -1;
      if (isMissingSource) {
        return;
      }

      isDragging = true;
      lift.raise({
        boards,
        source: own
      });
      liftSlots({
        boards,
        draggedId,
        isReduced
      });
    },
    follow({ event, grabX, grabY }: { event: PointerEvent; grabX: number; grabY: number }) {
      const dragged = source?.slots[fromIndex];
      if (!source || !target || !dragged) {
        return;
      }

      const left = event.clientX - grabX;
      const top = event.clientY - grabY;
      slideTo({
        slot: dragged,
        landing: {
          left,
          top
        }
      });

      const over =
        boardAt({
          boards,
          x: event.clientX,
          y: event.clientY
        }) ?? target;
      if (over !== target) {
        if (target !== source) {
          releaseBoard({
            board: target,
            draggedId
          });
        }

        target = over;
        toIndex = over === source ? fromIndex : -1;

        if (over === source) {
          reflow({
            source,
            draggedId,
            before: fromIndex
          });
        } else {
          closeSource({
            source,
            fromIndex
          });
        }
      }

      const isHome = target === source;
      const next = insertionIndex({
        centers: target.centers,
        fromIndex: isHome ? toIndex : -1,
        dragged: {
          x: left + dragged.width / 2,
          y: top + dragged.height / 2,
          height: dragged.height
        }
      });
      if (next === toIndex) {
        return;
      }

      toIndex = next;

      if (isHome) {
        reflow({
          source,
          draggedId,
          before: next
        });

        return;
      }

      openGap({
        board: target,
        before: next
      });
    },
    release: () => lift.release(),
    drop(isCancelled: boolean) {
      if (fromIndex === -1) {
        isDragging = false;
        lift.lower();

        return;
      }

      const dragged = source?.slots[fromIndex];
      const landing = landingSlot(isCancelled);
      if (!dragged || !landing) {
        void commit(isCancelled);

        return;
      }

      settleSlot({
        slot: dragged,
        landing,
        isReduced,
        onSettled() {
          void commit(isCancelled);
        }
      });
    }
  };
}
