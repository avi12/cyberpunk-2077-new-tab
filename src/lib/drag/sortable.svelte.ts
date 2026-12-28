import { untrack } from "svelte";

import { prefersReducedMotion } from "@/lib/effects/motion";
import { isElement, isHtmlElement } from "@/lib/validation/dom-guards";

import { ID_ATTRIBUTE, MEMBERS } from "./board";
import type { Member } from "./board";
import { createDragSession } from "./drag-session";
import type { SortableOptions } from "./sortable-options";

export type { SortableMove } from "./sortable-options";

/**
 * Geometry is snapshotted once at lift, so the landing slot is decided against a layout that is not
 * itself moving, and the order is written once on release rather than on every crossing - which is
 * what made the old engine stutter under the pointer.
 *
 * The engine stamps `touch-action: none` on whatever starts a drag, so a touch-drag reorders instead
 * of scrolling; only it knows which element that is.
 */

const ACTIVATION_DISTANCE = 8;

/** A drop must not also fire the click the browser synthesizes, which would open the link dropped. */
function swallowNextClick() {
  function onClick(event: Event) {
    event.stopPropagation();
    event.preventDefault();
  }

  addEventListener("click", onClick, {
    capture: true,
    once: true
  });
  setTimeout(() => removeEventListener("click", onClick, true), 0);
}

/**
 * Options arrive as a getter so the engine is built once per node. A rebuild mid-release would be a
 * bug: `commit` writes the new order before it clears the drag, so the teardown that write triggers
 * would re-enter `finish` on a drag that is still settling.
 */
export function sortable(options: () => SortableOptions) {
  return (node: HTMLElement) => {
    let current = untrack(options);
    let draggedId = "";
    let pointerId = -1;
    let startX = 0;
    let startY = 0;
    let grabX = 0;
    let grabY = 0;
    let listeners = new AbortController();
    const member: Member = {
      node,
      read: () => current
    };
    const session = createDragSession({
      member,
      isReduced: prefersReducedMotion()
    });

    function finish(isCancelled: boolean) {
      listeners.abort();
      listeners = new AbortController();
      session.release();
      pointerId = -1;

      const isClickOnly = !session.isDragging();
      if (isClickOnly) {
        return;
      }

      swallowNextClick();
      session.drop(isCancelled);
    }

    function onPointerMove(event: PointerEvent) {
      if (event.pointerId !== pointerId) {
        return;
      }

      if (!session.isDragging()) {
        if (Math.hypot(event.clientX - startX, event.clientY - startY) < ACTIVATION_DISTANCE) {
          return;
        }

        session.begin(draggedId);

        const isLiftRefused = !session.isDragging();
        if (isLiftRefused) {
          finish(true);

          return;
        }
      }

      event.preventDefault();
      session.follow({
        event,
        grabX,
        grabY
      });
    }

    function onPointerEnd(event: PointerEvent) {
      if (event.pointerId === pointerId) {
        finish(event.type === "pointercancel");
      }
    }

    function onKeyDown(event: KeyboardEvent) {
      const isNotCancel = event.key !== "Escape" || !session.isDragging();
      if (isNotCancel) {
        return;
      }

      event.preventDefault();
      finish(true);
    }

    function onPointerDown(event: PointerEvent) {
      const isNotDraggable = current.disabled || session.isDragging() || event.button !== 0 || !isElement(event.target);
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
      const { signal } = listeners;
      document.addEventListener("pointermove", onPointerMove, { signal });
      document.addEventListener("pointerup", onPointerEnd, { signal });
      document.addEventListener("pointercancel", onPointerEnd, { signal });
      addEventListener("keydown", onKeyDown, {
        capture: true,
        signal
      });
    }

    /**
     * `touch-action` is read when a touch lands, too late for any handler to set it, so every drag
     * target carries it from the moment it renders.
     */
    function stampTouchAction() {
      for (const child of node.querySelectorAll(`:scope > [${ID_ATTRIBUTE}]`)) {
        const elTarget = current.handle ? child.querySelector(current.handle) : child;
        if (isHtmlElement(elTarget)) {
          elTarget.style.touchAction = current.disabled ? "" : "none";
        }
      }
    }

    node.addEventListener("pointerdown", onPointerDown);
    MEMBERS.add(member);

    // Handles come and go with edit mode, so the stamp follows the rendered children rather than the
    // options, which change in the same flush but not necessarily after the DOM does.
    const observer = new MutationObserver(stampTouchAction);
    observer.observe(node, {
      childList: true,
      subtree: true
    });

    $effect(() => {
      current = options();
      stampTouchAction();

      const isDragRevoked = current.disabled && session.isDragging();
      if (isDragRevoked) {
        finish(true);
      }
    });

    return () => {
      observer.disconnect();
      MEMBERS.delete(member);
      node.removeEventListener("pointerdown", onPointerDown);
      finish(true);
    };
  };
}
