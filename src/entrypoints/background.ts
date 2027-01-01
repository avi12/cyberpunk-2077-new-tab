import type { Browser } from "wxt/browser";

import { defineBackground } from "#imports";
import { readCompanionRecords } from "@/features/companion/native";
import {
  COMPANION_REFRESH_ALARM,
  ensureCompanionRefreshAlarm,
  refreshCompanionSnapshots
} from "@/features/companion/refresh";
import { ensureCompanionWatch } from "@/features/companion/watch";
import type { ComposeSiteId } from "@/features/compose/sites";
import { isAtComposeSite } from "@/features/compose/sites";
import type { ComposeRequest } from "@/lib/messaging";
import { CompanionAnswer, ComposeOutcome, MessageType, onMessage, TabDisposition } from "@/lib/messaging";
import { forgetComposeRefusals, rememberComposeRefusal, reshuffleTips } from "@/lib/storage/items";
import { isOpenableUrl } from "@/lib/url";
import { isError } from "@/lib/validation/error-guards";

const COMPOSE_SCRIPT = "/compose.js";

/** A page that never reports itself finished still gets its one attempt. */
const READY_TIMEOUT_MS = 15_000;

/**
 * Chromium's words for a host closed to every extension, which is how Edge refuses Copilot. From
 * `kPolicyBlockedScripting` in Chromium's `extensions/common/constants.h`, and in the binary of Edge 159.
 * The wording is all there is to go by: such a host's address is hidden from us, exactly like that of a
 * page we hold no grant for (`PermissionsData::HasHostPermission`).
 */
const HOST_REFUSAL_WORDING = "ExtensionsSettings policy";

export default defineBackground(() => {
  // A refusal describes this browser run, not the reader, and `local:` would otherwise outlive it
  browser.runtime.onStartup.addListener(forgetComposeRefusals);

  const requestByTab = new Map<number, ComposeRequest>();

  /**
   * A tab reports itself several times, starting at `about:blank`, so inject on the first finished
   * report at the destination and stop listening, so later browsing in that tab is never injected.
   */
  function injectWhenReady({ tabId, siteId }: { tabId: number; siteId: ComposeSiteId }) {
    const attempt = Promise.withResolvers<ComposeOutcome>();

    async function inject() {
      browser.tabs.onUpdated.removeListener(onUpdated);
      clearTimeout(timeout);
      try {
        await browser.scripting.executeScript({
          target: {
            tabId
          },
          files: [COMPOSE_SCRIPT]
        });
        attempt.resolve(ComposeOutcome.COMPOSED);
      } catch (error) {
        // A closed tab, a sign-in page or a failed load says nothing about the host, and remembering one as
        // a refusal would keep the destination from being tried again this session
        const isHostRefused = isError(error) && error.message.includes(HOST_REFUSAL_WORDING);
        if (!isHostRefused) {
          attempt.resolve(ComposeOutcome.FAILED);

          return;
        }

        await rememberComposeRefusal(siteId);
        attempt.resolve(ComposeOutcome.REFUSED);
      }
    }

    function onUpdated(updatedId: number, changeInfo: Browser.tabs.OnUpdatedInfo, tab: Browser.tabs.Tab) {
      const isThisTabFinished = updatedId === tabId && changeInfo.status === browser.tabs.TabStatus.COMPLETE;
      if (!isThisTabFinished) {
        return;
      }

      const isAtDestination =
        tab.url !== undefined &&
        isAtComposeSite({
          url: tab.url,
          siteId
        });
      if (isAtDestination) {
        void inject();
      }
    }

    const timeout = setTimeout(() => {
      void inject();
    }, READY_TIMEOUT_MS);
    browser.tabs.onUpdated.addListener(onUpdated);

    return attempt.promise;
  }

  onMessage(MessageType.GET_TOP_SITES, () => browser.topSites.get());

  // Inline flags so they are literals and the whole block folds out of the Firefox worker
  if (import.meta.env.CHROME || import.meta.env.EDGE) {
    // Mirrors Edge, which starts its tip rotation somewhere new on every launch
    browser.runtime.onStartup.addListener(reshuffleTips);

    onMessage(MessageType.READ_COMPANION, async ({ data }) => {
      const result = await readCompanionRecords(data);
      // An answer proves the app is reachable, so open the watch now for an app started (or a
      // permission granted) after the browser. Not awaited - it serves the next tab, not this answer
      if (result.answer === CompanionAnswer.READ) {
        void ensureCompanionWatch();
      }

      return result;
    });

    browser.runtime.onStartup.addListener(refreshCompanionSnapshots);
    // Catches a watch that failed to open at startup and a write whose file event never arrived
    browser.alarms.onAlarm.addListener(alarm => {
      if (alarm.name === COMPANION_REFRESH_ALARM) {
        void refreshCompanionSnapshots();
        void ensureCompanionWatch();
      }
    });
    void ensureCompanionRefreshAlarm();
    void ensureCompanionWatch();
  }

  // Awaited: the browser refuses this with no active window, and the page must hear about it rather
  // than sit on SCANNING forever
  onMessage(MessageType.OPEN_PROMPT_TARGET, async ({ data, sender }) => {
    const { url, disposition, compose } = data;
    // Every sender is our own today, but a message is the one way in, so the URL is still validated
    if (!isOpenableUrl(url)) {
      return ComposeOutcome.FAILED;
    }

    const senderTabId = sender.tab?.id;

    const isReplacingSenderTab = disposition === TabDisposition.CURRENT && senderTabId !== undefined;
    const tab = isReplacingSenderTab
      ? await browser.tabs.update(senderTabId, { url })
      : await browser.tabs.create({ url });
    if (!compose) {
      return null;
    }

    if (tab?.id === undefined) {
      return ComposeOutcome.FAILED;
    }

    requestByTab.set(tab.id, compose);

    return injectWhenReady({
      tabId: tab.id,
      siteId: compose.siteId
    });
  });

  onMessage(MessageType.TAKE_COMPOSE_REQUEST, ({ sender }) => {
    const tabId = sender.tab?.id;
    if (tabId === undefined) {
      return null;
    }

    const request = requestByTab.get(tabId) ?? null;
    requestByTab.delete(tabId);

    return request;
  });

  onMessage(MessageType.SEARCH_WITH_DEFAULT_ENGINE, async ({ data }) => {
    await browser.search.query({
      text: data,
      disposition: browser.search.Disposition.CURRENT_TAB
    });
  });
});
