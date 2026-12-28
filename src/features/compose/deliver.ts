import type { TabDisposition } from "@/lib/messaging";
import { MessageType, sendMessage } from "@/lib/messaging";
import { wait } from "@/lib/wait";

import { composeAccess } from "./access.svelte";
import { COMPOSE_SITES, type ComposeSiteId } from "./sites";

/*
 * A prompt goes by the first carrier that fits: a script typing into the site's box, a link, or
 * otherwise the clipboard (announced, then the destination opens one paste away).
 */

/** Search engines cut URLs around 2000 characters, and percent-encoding inflates prose. */
const URL_PROMPT_CHARACTER_LIMIT = 1200;

/** Not a technical limit - the reader's patience with a script typing */
const COMPOSER_PROMPT_CHARACTER_LIMIT = 12_000;

export function promptBudgetFor(siteId: ComposeSiteId | null) {
  return siteId ? COMPOSER_PROMPT_CHARACTER_LIMIT : URL_PROMPT_CHARACTER_LIMIT;
}

/** Long enough to read six words, short enough that nobody thinks the click was ignored. */
const CLIPBOARD_NOTICE_DURATION_MS = 1800;

async function copyToClipboard(prompt: string) {
  try {
    await navigator.clipboard.writeText(prompt);

    return true;
  } catch {
    return false;
  }
}

/**
 * `url` is the prompt as a link, swapped for the site's own address when the prompt outgrows it.
 * `siteId` is null for a destination that only reads its link.
 */
export async function handOffPrompt({
  siteId,
  url,
  prompt,
  disposition,
  onCopied
}: {
  siteId: ComposeSiteId | null;
  url: string;
  prompt: string;
  disposition: TabDisposition;
  onCopied: (isCopied: boolean) => void;
}) {
  const isCarriedByUrl = prompt.length <= URL_PROMPT_CHARACTER_LIMIT;
  // Never asks: the press's one dialog was spent in `allowAlongside`, and the gesture is gone by now
  const compose =
    siteId && composeAccess.canCompose(siteId)
      ? {
          siteId,
          prompt
        }
      : null;
  const isDelivered = siteId ? compose : isCarriedByUrl;
  if (!isDelivered) {
    // Told before the pause, so the pause is the reader's time to read the notice
    onCopied(await copyToClipboard(prompt));
    await wait(CLIPBOARD_NOTICE_DURATION_MS);
  }

  await sendMessage(MessageType.OPEN_PROMPT_TARGET, {
    // Prefer the link even with a script, so the prompt is in the box if the script never finds it
    url: isCarriedByUrl || !siteId ? url : COMPOSE_SITES[siteId].url,
    disposition,
    compose
  });
}
