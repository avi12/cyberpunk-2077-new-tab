import { isHtmlElement } from "@/lib/validation/dom-guards";

import type { SlotCenter } from "./reorder";
import type { SortableOptions } from "./sortable-options";

export interface Slot {
  id: string;
  element: HTMLElement;
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface Board {
  node: HTMLElement;
  key: string;
  bounds: DOMRect;
  slots: Slot[];
  /** The trailing cell holding no item - where one appended to this container would land. */
  spare: Slot | null;
  ids: string[];
  centers: SlotCenter[];
}

export interface Member {
  node: HTMLElement;
  read: () => SortableOptions;
}

export const ID_ATTRIBUTE = "data-sortable-id";

/** Every list on the page, in or out of a group. */
export const MEMBERS = new Set<Member>();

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

  return {
    node: member.node,
    key: member.read().groupKey ?? "",
    bounds: member.node.getBoundingClientRect(),
    slots,
    spare,
    ids: slots.map(slot => slot.id),
    centers: slots.map(centerOf)
  };
}

/** The member's own board comes first, followed by every enabled peer in its group. */
export function measureGroup(member: Member) {
  const { group } = member.read();
  const peers = [...MEMBERS].filter(
    peer => group && peer !== member && peer.read().group === group && !peer.read().disabled
  );
  const own = measureBoard(member);

  return {
    own,
    boards: [own, ...peers.map(measureBoard)]
  };
}

export function boardAt({ boards, x, y }: { boards: Board[]; x: number; y: number }) {
  return boards.find(({ bounds }) => x >= bounds.left && x <= bounds.right && y >= bounds.top && y <= bounds.bottom);
}
