import type { AccessRequest } from "@/lib/permissions";
import { hasAccess, requestAccess, requestAccessTogether } from "@/lib/permissions";
import { composeRefusalsItem } from "@/lib/storage/items";

import { composeAccessRequest, ComposeSiteId } from "./sites";

/**
 * A site needs both the reader's grant and the browser not refusing the script. Refusals are
 * discovered by trying, since a browser or enterprise policy can block a host regardless of grants.
 */
class ComposeAccess {
  granted = $state<ComposeSiteId[]>([]);

  refused = $state<ComposeSiteId[]>([]);

  canCompose(siteId: ComposeSiteId) {
    return this.granted.includes(siteId) && !this.refused.includes(siteId);
  }

  isWorthAsking(siteId: ComposeSiteId) {
    return !this.granted.includes(siteId) && !this.refused.includes(siteId);
  }

  async refresh() {
    const siteIds = Object.values(ComposeSiteId);
    const [granted, refused] = await Promise.all([
      Promise.all(siteIds.map(siteId => hasAccess(composeAccessRequest(siteId)))),
      composeRefusalsItem.getValue()
    ]);

    this.granted = siteIds.filter((_, i) => granted[i]);
    this.refused = refused;
  }

  /** Only call straight from a click: a permission prompt needs the user gesture */
  async allow(siteId: ComposeSiteId) {
    const isGranted = await requestAccess(composeAccessRequest(siteId));
    if (isGranted) {
      this.granted.push(siteId);
    }

    return isGranted;
  }

  /**
   * `also` joins the same dialog because one press only buys one: the gesture expires while the
   * first dialog is read, so a second request would be refused.
   */
  async allowAlongside({ siteId, also = null }: { siteId: ComposeSiteId | null; also?: AccessRequest | null }) {
    const siteRequest = siteId && this.isWorthAsking(siteId) ? composeAccessRequest(siteId) : null;
    await requestAccessTogether([siteRequest, also]);
    await this.refresh();
  }
}

export const composeAccess = new ComposeAccess();
