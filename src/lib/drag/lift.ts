import type { Board } from "./board";

export const LIFTED_Z_INDEX = "999";
const SHIELD_Z_INDEX = "998";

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

/** What the page around a drag needs for the card to travel over it, and the way back. */
export function createLift() {
  let elShield: HTMLElement | null = null;
  let elRaised: HTMLElement | null = null;
  let raisedPosition = "";
  let raisedZIndex = "";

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
  function raiseBranch({ boards, source }: { boards: Board[]; source: Board }) {
    const isSingleBoard = boards.length < 2;
    if (isSingleBoard) {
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

  return {
    raise({ boards, source }: { boards: Board[]; source: Board }) {
      raiseShield();
      raiseBranch({
        boards,
        source
      });
      document.body.style.userSelect = "none";
    },
    /** The pointer is up, so the page takes input again while the card settles. */
    release() {
      document.body.style.userSelect = "";
      elShield?.remove();
      elShield = null;
    },
    lower() {
      if (!elRaised) {
        return;
      }

      elRaised.style.position = raisedPosition;
      elRaised.style.zIndex = raisedZIndex;
      elRaised = null;
    }
  };
}
