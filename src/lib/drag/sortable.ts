import { prefersReducedMotion } from "@/lib/effects/motion";
import { isElement, isHtmlElement } from "@/lib/validation/dom-guards";

import { ID_ATTRIBUTE, joinGroup, leaveGroup } from "./board";
import type { Member } from "./board";
import { createDragSession } from "./drag-session";
import type { SortableOptions } from "./sortable-options";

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
  let draggedId = "";
  let pointerId = -1;
  let startX = 0;
  let startY = 0;
  let grabX = 0;
  let grabY = 0;
  const member: Member = {
    node,
    read: () => current
  };
  const session = createDragSession({
    member,
    isReduced: prefersReducedMotion()
  });

  function finish(isCancelled: boolean) {
    document.removeEventListener("pointermove", onPointerMove);
    document.removeEventListener("pointerup", onPointerUp);
    document.removeEventListener("pointercancel", onPointerCancel);
    removeEventListener("keydown", onKeyDown, true);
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
  joinGroup({
    name: current.group,
    member
  });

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
        leaveGroup({
          name: current.group,
          member
        });
        joinGroup({
          name: next.group,
          member
        });
      }

      current = next;
      stampTouchAction();

      const isDragRevoked = next.disabled && session.isDragging();
      if (isDragRevoked) {
        finish(true);
      }
    },
    destroy() {
      observer.disconnect();
      leaveGroup({
        name: current.group,
        member
      });
      node.removeEventListener("pointerdown", onPointerDown);
      finish(true);
    }
  };
}
