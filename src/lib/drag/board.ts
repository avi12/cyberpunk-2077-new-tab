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

export interface Member {
  node: HTMLElement;
  read: () => SortableOptions;
}

export const ID_ATTRIBUTE = "data-sortable-id";

const GROUPS = new Map<string, Set<Member>>();

export function joinGroup({ name, member }: { name: string | undefined; member: Member }) {
  if (!name) {
    return;
  }

  const members = GROUPS.get(name) ?? new Set<Member>();
  members.add(member);
  GROUPS.set(name, members);
}

export function leaveGroup({ name, member }: { name: string | undefined; member: Member }) {
  if (name) {
    GROUPS.get(name)?.delete(member);
  }
}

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

/** The member's own board comes first, followed by every enabled peer in its group. */
export function measureGroup(member: Member) {
  const group = GROUPS.get(member.read().group ?? "") ?? new Set<Member>();
  const peers = [...group].filter(peer => peer.node !== member.node && !peer.read().disabled);
  const own = measureBoard(member);

  return {
    own,
    boards: [own, ...peers.map(measureBoard)]
  };
}

export function boardAt({ boards, x, y }: { boards: Board[]; x: number; y: number }) {
  for (const board of boards) {
    const isInside = x >= board.left && x <= board.right && y >= board.top && y <= board.bottom;
    if (isInside) {
      return board;
    }
  }

  return null;
}
