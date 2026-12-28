/*
 * Only sites where a link alone does not send the prompt (the box is filled but unsent, or not filled
 * at all) - a script finishes the job there, which needs a host permission.
 */

export enum ComposeSiteId {
  CLAUDE = "claude",
  COPILOT = "copilot"
}

interface ComposeSite {
  /** Also the origin a tab is recognised by */
  url: string;
  composerSelector: string;
  /**
   * For an editor that drops an insertion's line breaks (Copilot's, measured). Absent means typed,
   * because some sites turn a large paste into an attachment.
   */
  isPromptPasted?: true;
  /** Copilot ignores its prompt parameter (measured). Never defaulted, so no row hides that */
  isPromptCarriedByUrl: boolean;
  submitSelector: string;
}

/** prosemirror-view's own class, which survives Claude's redesigns. Taken from the library, not a live page */
const CLAUDE_COMPOSER_SELECTOR = 'div.ProseMirror[contenteditable="true"]';

/** Microsoft's own id, which survives redesigns and translations */
const COPILOT_COMPOSER_SELECTOR = '#m365-chat-editor-target-element[contenteditable="true"]';

/** No test id and a localized `aria-label`, so the one unhashed class is the anchor */
const COPILOT_SUBMIT_SELECTOR = "button.fai-SendButton";

export const COMPOSE_SITES: Record<ComposeSiteId, ComposeSite> = {
  [ComposeSiteId.CLAUDE]: {
    url: "https://claude.ai/new",
    composerSelector: CLAUDE_COMPOSER_SELECTOR,
    isPromptCarriedByUrl: true,
    submitSelector: '[data-testid="chat-input-send"]'
  },
  // `/chat` directly: the root redirects there, and the tab could report finished before the bounce
  [ComposeSiteId.COPILOT]: {
    url: "https://copilot.com/chat",
    composerSelector: COPILOT_COMPOSER_SELECTOR,
    isPromptPasted: true,
    isPromptCarriedByUrl: false,
    submitSelector: COPILOT_SUBMIT_SELECTOR
  }
};

function composeOrigin(siteId: ComposeSiteId) {
  return new URL(COMPOSE_SITES[siteId].url).origin;
}

export function composeAccessRequest(siteId: ComposeSiteId) {
  return { origins: [`${composeOrigin(siteId)}/*`] };
}

/** By origin, so a redirect within the site still counts */
export function isAtComposeSite({ url, siteId }: { url: string; siteId: ComposeSiteId }) {
  return URL.parse(url)?.origin === composeOrigin(siteId);
}
