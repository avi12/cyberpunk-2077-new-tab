import { readCompanion, rememberedCompanion } from "@/features/companion/bridge";
import { tipsTurnItem } from "@/lib/storage/items";
import { CompanionRequest } from "@/shared/companion-protocol";

import { parseTips } from "./model";

function tipFamily(turn: number) {
  return {
    request: CompanionRequest.TIPS,
    parse: (raw: unknown) =>
      parseTips({
        raw,
        turn
      })
  };
}

/**
 * The turn only advances when there were tips to show, so an unreachable app does not skip the reader
 * through the catalogue. Read through the app rather than Edge's public tip endpoint, because only the
 * app sees the catalogue cached for the reader's own profile.
 *
 * Nor does it advance a turn that moved during the read: the launch shuffle and every other open tab
 * write it too, and this one would put the old rotation back over theirs.
 */
export async function readTips() {
  const turn = await tipsTurnItem.getValue();
  const read = await readCompanion(tipFamily(turn));
  const isTurnSpent = read.cards.length > 0 && (await tipsTurnItem.getValue()) === turn;
  if (isTurnSpent) {
    await tipsTurnItem.setValue(turn + 1);
  }

  return read;
}

/** Does not spend the turn: the live read follows at once, and a moved deal would redraw the row for nothing. */
export async function rememberedTips() {
  return rememberedCompanion(tipFamily(await tipsTurnItem.getValue()));
}
