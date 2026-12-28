import { defineUnlistedScript } from "#imports";
import { COMPOSE_SITES } from "@/features/compose/sites";
import type { ComposeRequest } from "@/lib/messaging";
import { MessageType, sendMessage } from "@/lib/messaging";
import { wait } from "@/lib/wait";

/*
 * Unlisted rather than a content script: a declared one would ask for the sites at install, and a
 * registered one would fire on every future visit. `executeScript` takes a file or a function with
 * arguments, never both, so the prompt is fetched from the background - which is also how a prompt
 * too long for a URL gets delivered.
 */

/** A composer mounts well after the page reports itself finished, and is swapped after that. */
const DELIVER_TIMEOUT_MS = 20_000;
const DELIVER_POLL_INTERVAL_MS = 120;

const PLAIN_TEXT_MIME_TYPE = "text/plain";

/**
 * Only the first line can be checked for: `textContent` runs an editor's paragraphs together and a
 * composer may drop line breaks.
 */
function firstLineOf(prompt: string) {
  return prompt.split("\n").find(line => line.trim() !== "") ?? prompt;
}

function composerText(composer: HTMLElement) {
  return composer instanceof HTMLTextAreaElement ? composer.value : composer.textContent;
}

/**
 * React only believes its own installed setter, so assigning `value` leaves the send button
 * disabled. The prototype's setter plus an `input` event makes React agree.
 */
function fillField({ composer, prompt }: { composer: HTMLTextAreaElement; prompt: string }) {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value");
  descriptor?.set?.call(composer, prompt);
  composer.dispatchEvent(new Event("input", { bubbles: true }));
}

/**
 * A rich-text editor only changes for user-like input events. `execCommand("insertText")` is
 * deprecated but the only way to insert a whole prompt at once (a large paste becomes an attachment
 * on some sites). The editor keeps its own cursor, so a second insertion appends rather than
 * replaces - measured on Copilot - which is why only an empty box is filled.
 */
function insertIntoEditor({
  composer,
  prompt,
  isPasted
}: {
  composer: HTMLElement;
  prompt: string;
  isPasted: boolean;
}) {
  composer.focus();
  const range = document.createRange();
  range.selectNodeContents(composer);
  const selection = getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);

  if (!isPasted) {
    document.execCommand("insertText", false, prompt);

    return;
  }

  // A private DataTransfer, so the reader's system clipboard is never read or overwritten
  const transfer = new DataTransfer();
  transfer.setData(PLAIN_TEXT_MIME_TYPE, prompt);
  composer.dispatchEvent(
    new ClipboardEvent("paste", {
      bubbles: true,
      cancelable: true,
      clipboardData: transfer
    })
  );
}

/**
 * Queried every time because Copilot swaps its editor node out while starting up (measured),
 * orphaning any held reference.
 */
function findComposer({ siteId }: ComposeRequest) {
  return document.querySelector<HTMLElement>(COMPOSE_SITES[siteId].composerSelector);
}

function isComposerHoldingPrompt(request: ComposeRequest) {
  const composer = findComposer(request);

  return composer !== null && composerText(composer).includes(firstLineOf(request.prompt));
}

/** Only into an empty box, since an insertion appends rather than replaces. */
function offerPrompt(request: ComposeRequest) {
  const composer = findComposer(request);
  const isEmptyBox = composer !== null && composerText(composer).trim() === "";
  if (!isEmptyBox) {
    return;
  }

  const { siteId, prompt } = request;
  if (composer instanceof HTMLTextAreaElement) {
    fillField({
      composer,
      prompt
    });

    return;
  }

  insertIntoEditor({
    composer,
    prompt,
    isPasted: COMPOSE_SITES[siteId].isPromptPasted === true
  });
}

/**
 * Re-checks the box after finding the send button: a page still starting up can replace the box in
 * between, and Copilot then posted an empty message. Anything lost is offered again next round.
 */
function deliverOnce(request: ComposeRequest) {
  if (!isComposerHoldingPrompt(request)) {
    offerPrompt(request);

    return false;
  }

  const submit = document.querySelector<HTMLButtonElement>(COMPOSE_SITES[request.siteId].submitSelector);
  const isReadyToSend = submit !== null && !submit.disabled && isComposerHoldingPrompt(request);
  if (isReadyToSend) {
    submit.click();
  }

  return isReadyToSend;
}

export default defineUnlistedScript({
  // Must agree with `wxt.config.ts`, which gives Firefox no compose origins to grant
  exclude: ["firefox"],
  // Named, so the return value comes back through `executeScript`
  globalName: "composePrompt",
  async main() {
    const request = await sendMessage(MessageType.TAKE_COMPOSE_REQUEST, undefined);
    if (!request) {
      return "nothing to send";
    }

    const deadline = Temporal.Now.instant().add({ milliseconds: DELIVER_TIMEOUT_MS });
    for (;;) {
      if (deliverOnce(request)) {
        return "sent";
      }

      const isPastDeadline = Temporal.Instant.compare(Temporal.Now.instant(), deadline) > 0;
      if (isPastDeadline) {
        // Whatever landed stays, so the reader is one press from sending
        return "left in the box";
      }

      await wait(DELIVER_POLL_INTERVAL_MS);
    }
  }
});
