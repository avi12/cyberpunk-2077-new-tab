import { tick } from "svelte";

import { isElement, isHtmlElement } from "@/lib/validation/dom-guards";

import { prefersReducedMotion } from "@/lib/effects/motion";
import { insertionIndex, reorderedIds } from "./reorder";
import type { SlotCenter } from "./reorder";
import { withViewTransition } from "@/lib/effects/view-transition";

/**
 * Geometry is snapshotted once at lift, so the landing slot is decided against a layout that is not
 * itself moving, and the order is written once on release rather than on every crossing - which is
 * what made the old engine stutter under the pointer.
 *
 * The engine stamps `touch-action: none` on whatever starts a drag, so a touch-drag reorders instead
 * of scrolling; only it knows which element that is.
 */

export interface SortableMove {
  id: string;
  fromKey: string;
  toKey: string;
  toIndex: number;
}

export interface SortableOptions {
  ids: string[];
  onReorder: (ids: string[]) => void;
  /** Containers naming the same group hand items to each other. */
  group?: string;
  /** Comes back on a move as `fromKey` or `toKey`. */
  groupKey?: string;
  onMove?: (move: SortableMove) => void;
  handle?: string;
  disabled?: boolean;
}

interface Slot {
  id: string;
  element: HTMLElement;
  left: number;
  top: number;
  width: number;
  height: number;
}

interface Board {
  node: HTMLElement;
  key: string;
  left: number;
  top: number;
  right: number;
  bottom: number;
  slots: Slot[];
  /** The trailing cell holding no item - where one appended to this container would land. */
  spare: Slot | null;
  ids: string[];
  centers: SlotCenter[];
}

interface Position {
  left: number;
  top: number;
}

interface Member {
  node: HTMLElement;
  read: () => SortableOptions;
}

const ID_ATTRIBUTE = "data-sortable-id";

const DRAGGING_CLASS = "sortable-dragging";

const ACTIVATION_DISTANCE = 8;

const SIBLING_SLIDE_MS = 240;
const SETTLE_MS = 300;

const SLIDE_EASE = "cubic-bezier(0.2, 0, 0, 1)";
const SETTLE_EASE = "cubic-bezier(0.34, 1.35, 0.5, 1)";

const LIFTED_Z_INDEX = "999";
const SHIELD_Z_INDEX = "998";

const GROUPS = new Map<string, Set<Member>>();

function centerOf(slot: Slot) {
  return {
    x: slot.left + slot.width / 2,
    y: slot.top + slot.height / 2,
    height: slot.height
  };
}

function slotOf({ id, element }: { id: string; element: HTMLElement }) {
  const rect = element.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) {
    return null;
  }

  return {
    id,
    element,
    left: rect.left,
    top: rect.top,
    width: rect.width,
    height: rect.height
  };
}

function measureBoard(member: Member) {
  const slots: Slot[] = [];
  let spare: Slot | null = null;

  for (const child of member.node.children) {
    if (!isHtmlElement(child)) {
      continue;
    }

    const id = child.getAttribute(ID_ATTRIBUTE);
    const slot = slotOf({
      id: id ?? "",
      element: child
    });
    if (!slot) {
      continue;
    }

    if (id) {
      slots.push(slot);
      continue;
    }

    // A child carries no id only at the end of a list - the add tile - so the last one is the spare.
    spare = slot;
  }

  const rect = member.node.getBoundingClientRect();

  return {
    node: member.node,
    key: member.read().groupKey ?? "",
    left: rect.left,
    top: rect.top,
    right: rect.right,
    bottom: rect.bottom,
    slots,
    spare,
    ids: slots.map(slot => slot.id),
    centers: slots.map(centerOf)
  };
}

function commonAncestor(nodes: HTMLElement[]) {
  let ancestor: HTMLElement | null = null;
  for (const node of nodes) {
    ancestor ??= node;
    while (!ancestor.contains(node) && ancestor.parentElement) {
      ancestor = ancestor.parentElement;
    }
  }

  return ancestor;
}

/** A drop must not also fire the click the browser synthesizes, which would open the link dropped. */
function swallowNextClick() {
  function onClick(event: Event) {
    event.stopPropagation();

    if (event.cancelable) {
      event.preventDefault();
    }

    removeEventListener("click", onClick, true);
  }

  addEventListener("click", onClick, true);
  setTimeout(() => removeEventListener("click", onClick, true), 0);
}

export function sortableEngine({ node, options }: { node: HTMLElement; options: SortableOptions }) {
  let current = options;
  let boards: Board[] = [];
  let source: Board | null = null;
  let target: Board | null = null;
  let draggedId = "";
  let fromIndex = -1;
  let toIndex = -1;
  let pointerId = -1;
  let startX = 0;
  let startY = 0;
  let grabX = 0;
  let grabY = 0;
  let isDragging = false;
  let elShield: HTMLElement | null = null;
  let elRaised: HTMLElement | null = null;
  let raisedPosition = "";
  let raisedZIndex = "";
  const isReduced = prefersReducedMotion();
  const member: Member = {
    node,
    read: () => current
  };

  function joinGroup(name: string | undefined) {
    if (!name) {
      return;
    }

    const members = GROUPS.get(name) ?? new Set<Member>();
    members.add(member);
    GROUPS.set(name, members);
  }

  function leaveGroup(name: string | undefined) {
    if (name) {
      GROUPS.get(name)?.delete(member);
    }
  }

  function snapshot() {
    const group = GROUPS.get(current.group ?? "") ?? new Set<Member>();
    const peers = [...group].filter(peer => peer.node !== node && !peer.read().disabled);
    const own = measureBoard(member);
    boards = [own, ...peers.map(measureBoard)];
    source = own;
    target = own;
    fromIndex = own.ids.indexOf(draggedId);
    toIndex = fromIndex;
  }

  /** Transparent, so the drag owns every surface it passes over. */
  function raiseShield() {
    elShield = document.createElement("div");
    elShield.style.position = "fixed";
    elShield.style.inset = "0";
    elShield.style.zIndex = SHIELD_Z_INDEX;
    document.body.append(elShield);
  }

  /**
   * Each section paints in its own stacking context, so a card lifted out of one would travel under
   * the next. Raising the branch the source sits in carries the card over its neighbours.
   */
  function raiseBranch() {
    const isSingleBoard = boards.length < 2;
    if (isSingleBoard) {
      return;
    }

    if (!source) {
      return;
    }

    const root = commonAncestor(boards.map(board => board.node));
    let branch = source.node;
    while (branch.parentElement && branch.parentElement !== root) {
      branch = branch.parentElement;
    }

    if (branch === source.node) {
      return;
    }

    elRaised = branch;
    raisedPosition = branch.style.position;
    raisedZIndex = branch.style.zIndex;
    branch.style.position = "relative";
    branch.style.zIndex = LIFTED_Z_INDEX;
  }

  function lowerBranch() {
    if (!elRaised) {
      return;
    }

    elRaised.style.position = raisedPosition;
    elRaised.style.zIndex = raisedZIndex;
    elRaised = null;
  }

  function slideTo({ slot, landing }: { slot: Slot; landing: Position }) {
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

  function reflow(before: number) {
    if (!source) {
      return;
    }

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

  function closeSource() {
    if (!source) {
      return;
    }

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

  function openGap({ board, before }: { board: Board; before: number }) {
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

  function releaseBoard(board: Board) {
    for (const slot of board.slots) {
      if (slot.id === draggedId) {
        continue;
      }

      slot.element.style.translate = "";
    }
  }

  function beginDrag() {
    snapshot();

    const isMissingSource = !source || fromIndex === -1;
    if (isMissingSource) {
      return;
    }

    isDragging = true;
    raiseShield();
    raiseBranch();
    document.body.style.userSelect = "none";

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

  function boardAt({ x, y }: { x: number; y: number }) {
    for (const board of boards) {
      const isInside = x >= board.left && x <= board.right && y >= board.top && y <= board.bottom;
      if (isInside) {
        return board;
      }
    }

    return null;
  }

  function follow(event: PointerEvent) {
    const dragged = source?.slots[fromIndex];
    if (!source || !target || !dragged) {
      return;
    }

    const left = event.clientX - grabX;
    const top = event.clientY - grabY;
    dragged.element.style.translate = `${left - dragged.left}px ${top - dragged.top}px`;

    const over =
      boardAt({
        x: event.clientX,
        y: event.clientY
      }) ?? target;
    if (over !== target) {
      if (target !== source) {
        releaseBoard(target);
      }

      target = over;
      toIndex = over === source ? fromIndex : -1;

      if (over === source) {
        reflow(fromIndex);
      } else {
        closeSource();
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
      reflow(next);

      return;
    }

    openGap({
      board: target,
      before: next
    });
  }

  function clearStyles() {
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

    lowerBranch();
  }

  function reportDrop({ from, to }: { from: Board; to: Board }) {
    if (to === from) {
      current.onReorder(
        reorderedIds({
          ids: from.ids,
          fromIndex,
          toIndex
        })
      );

      return;
    }

    current.onMove?.({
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

  function settle(isCancelled: boolean) {
    const dragged = source?.slots[fromIndex];
    const landing = landingSlot(isCancelled);
    if (!dragged || !landing) {
      void commit(isCancelled);

      return;
    }

    if (isReduced) {
      slideTo({
        slot: dragged,
        landing
      });
      void commit(isCancelled);

      return;
    }

    /**
     * A card is as tall as the row it was lifted from, and the row it lands in is often a different
     * size - so it grows or shrinks into the slot rather than snapping to it when the order commits.
     */
    const isResizing = landing.width !== dragged.width || landing.height !== dragged.height;
    if (isResizing) {
      sizeTo({
        slot: dragged,
        landing: dragged
      });
    }

    dragged.element.style.transition = [
      `translate ${SETTLE_MS}ms ${SETTLE_EASE}`,
      `width ${SETTLE_MS}ms ${SLIDE_EASE}`,
      `height ${SETTLE_MS}ms ${SLIDE_EASE}`
    ].join(", ");
    requestAnimationFrame(() => {
      slideTo({
        slot: dragged,
        landing
      });

      if (isResizing) {
        sizeTo({
          slot: dragged,
          landing
        });
      }
    });
    setTimeout(() => {
      void commit(isCancelled);
    }, SETTLE_MS);
  }

  function finish(isCancelled: boolean) {
    document.removeEventListener("pointermove", onPointerMove);
    document.removeEventListener("pointerup", onPointerUp);
    document.removeEventListener("pointercancel", onPointerCancel);
    removeEventListener("keydown", onKeyDown, true);
    document.body.style.userSelect = "";
    elShield?.remove();
    elShield = null;
    pointerId = -1;

    if (!isDragging) {
      return;
    }

    swallowNextClick();

    if (fromIndex === -1) {
      isDragging = false;
      lowerBranch();

      return;
    }

    settle(isCancelled);
  }

  function onPointerMove(event: PointerEvent) {
    if (event.pointerId !== pointerId) {
      return;
    }

    if (!isDragging) {
      if (Math.hypot(event.clientX - startX, event.clientY - startY) < ACTIVATION_DISTANCE) {
        return;
      }

      beginDrag();

      if (!isDragging) {
        finish(true);

        return;
      }
    }

    event.preventDefault();
    follow(event);
  }

  function onPointerUp(event: PointerEvent) {
    if (event.pointerId === pointerId) {
      finish(false);
    }
  }

  function onPointerCancel(event: PointerEvent) {
    if (event.pointerId === pointerId) {
      finish(true);
    }
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key !== "Escape" || !isDragging) {
      return;
    }

    event.preventDefault();
    finish(true);
  }

  function onPointerDown(event: PointerEvent) {
    const isNotDraggable = current.disabled || isDragging || event.button !== 0 || !isElement(event.target);
    if (isNotDraggable) {
      return;
    }

    const isOutsideHandle = current.handle && !event.target.closest(current.handle);
    if (isOutsideHandle) {
      return;
    }

    const child = event.target.closest(`[${ID_ATTRIBUTE}]`);
    const isForeignChild = !isHtmlElement(child) || child.parentElement !== node;
    if (isForeignChild) {
      return;
    }

    const id = child.getAttribute(ID_ATTRIBUTE);
    if (!id) {
      return;
    }

    draggedId = id;
    pointerId = event.pointerId;
    startX = event.clientX;
    startY = event.clientY;
    const rect = child.getBoundingClientRect();
    grabX = event.clientX - rect.left;
    grabY = event.clientY - rect.top;
    document.addEventListener("pointermove", onPointerMove);
    document.addEventListener("pointerup", onPointerUp);
    document.addEventListener("pointercancel", onPointerCancel);
    addEventListener("keydown", onKeyDown, true);
  }

  /**
   * `touch-action` is read when a touch lands, too late for any handler to set it, so every drag
   * target carries it from the moment it renders.
   */
  function stampTouchAction() {
    for (const child of node.children) {
      const isNotSortableChild = !isHtmlElement(child) || !child.hasAttribute(ID_ATTRIBUTE);
      if (isNotSortableChild) {
        continue;
      }

      const elTarget = current.handle ? child.querySelector(current.handle) : child;
      if (isHtmlElement(elTarget)) {
        elTarget.style.touchAction = current.disabled ? "" : "none";
      }
    }
  }

  node.addEventListener("pointerdown", onPointerDown);
  joinGroup(current.group);

  // Handles come and go with edit mode, so the stamp follows the rendered children rather than the
  // options, which change in the same flush but not necessarily after the DOM does.
  const observer = new MutationObserver(stampTouchAction);
  observer.observe(node, {
    childList: true,
    subtree: true
  });
  stampTouchAction();

  return {
    update(next: SortableOptions) {
      if (next.group !== current.group) {
        leaveGroup(current.group);
        joinGroup(next.group);
      }

      current = next;
      stampTouchAction();

      if (next.disabled && isDragging) {
        finish(true);
      }
    },
    destroy() {
      observer.disconnect();
      leaveGroup(current.group);
      node.removeEventListener("pointerdown", onPointerDown);
      finish(true);
    }
  };
}
