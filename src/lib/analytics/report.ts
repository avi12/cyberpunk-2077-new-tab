import { BROWSER_NAME } from "@/features/companion/setup/platform";
import { analyticsSessionItem } from "@/lib/storage/items";

import { getOrCreateClientId } from "./client-id";
import { isAnalyticsEnabled } from "./consent";
import { AnalyticsUserProperty, MAX_PARAM_VALUE_LENGTH, MAX_USER_PROPERTY_VALUE_LENGTH } from "./definitions";
import type { AnalyticsEvent, AnalyticsParam } from "./definitions";

/**
 * The Measurement Protocol, since an extension cannot load gtag.js as remote code.
 *
 * Deliberately not `@wxt-dev/analytics`: WXT injects its plugin into every entrypoint, including
 * the compose script injected into claude.ai, which measured 5.20 kB before and 126.13 kB after.
 *
 * @see https://developers.google.com/analytics/devguides/collection/protocol/ga4/reference
 */
const COLLECT_URL = "https://www.google-analytics.com/mp/collect";

const MEASUREMENT_ID = import.meta.env.VITE_GA4_MEASUREMENT_ID;
const API_SECRET = import.meta.env.VITE_GA4_API_SECRET;

const SESSION_LENGTH_MINUTES = 30;
const MIN_ENGAGEMENT_MS = 100;
const MAX_ENGAGEMENT_MS = 60_000;
const MICROSECONDS_PER_MS = 1000;

/** Names that carry a person rather than a fact. Values that look like an address are refused too. */
const FORBIDDEN_PARAMS = new Set(["email", "name", "phone", "address", "page_referrer", "query", "prompt"]);

type ReportedParams = Partial<Record<AnalyticsParam, string | number | boolean>>;

interface ReportedEvent {
  name: AnalyticsEvent;
  params?: ReportedParams | undefined;
}

function isSendable([key, value]: [string, string | number | boolean]) {
  if (FORBIDDEN_PARAMS.has(key)) {
    return false;
  }

  return typeof value !== "string" || (value.length <= MAX_PARAM_VALUE_LENGTH && !value.startsWith("http"));
}

/** A parameter is dropped rather than trimmed: half a value in a report reads as data and is not. */
function sendableParams(params: ReportedParams) {
  return Object.fromEntries(Object.entries(params).filter(isSendable));
}

/** GA4 keeps the latest value against the client id, so these are not repeated as event params. */
function userProperties() {
  const values: Record<AnalyticsUserProperty, string> = {
    [AnalyticsUserProperty.EXTENSION_VERSION]: browser.runtime.getManifest().version,
    [AnalyticsUserProperty.BROWSER_NAME]: BROWSER_NAME,
    [AnalyticsUserProperty.UI_LANGUAGE]: browser.i18n.getUILanguage()
  };

  return Object.fromEntries(
    Object.entries(values)
      .filter(([, value]) => value)
      .map(([name, value]) => [name, { value: value.slice(0, MAX_USER_PROPERTY_VALUE_LENGTH) }])
  );
}

/**
 * The Measurement Protocol has no session of its own: the id and the engagement time are ours to
 * keep, or every event arrives as its own session and no report can say anybody did two things.
 */
async function currentSession() {
  const previous = await analyticsSessionItem.getValue();
  const nowMs = Temporal.Now.instant().epochMilliseconds;
  const sinceLastMs = nowMs - (previous?.atMs ?? 0);
  const sessionLengthMs = Temporal.Duration.from({ minutes: SESSION_LENGTH_MINUTES }).total("milliseconds");
  const ongoing = sinceLastMs > sessionLengthMs ? null : previous;
  const sessionId = ongoing?.sessionId ?? nowMs.toString();

  await analyticsSessionItem.setValue({
    sessionId,
    atMs: nowMs
  });

  return {
    sessionId,
    engagementMs: ongoing ? Math.min(Math.max(sinceLastMs, MIN_ENGAGEMENT_MS), MAX_ENGAGEMENT_MS) : MIN_ENGAGEMENT_MS
  };
}

async function report({ name, params = {} }: ReportedEvent) {
  const isUnavailable = !MEASUREMENT_ID || !API_SECRET || !(await isAnalyticsEnabled());
  if (isUnavailable) {
    return;
  }

  const session = await currentSession();
  await fetch(
    `${COLLECT_URL}?${new URLSearchParams({
      measurement_id: MEASUREMENT_ID,
      api_secret: API_SECRET
    })}`,
    {
      method: "POST",
      body: JSON.stringify({
        client_id: await getOrCreateClientId(),
        timestamp_micros: Temporal.Now.instant().epochMilliseconds * MICROSECONDS_PER_MS,
        user_properties: userProperties(),
        /* None of this is advertising data and none of it may become any, so both are refused. */
        consent: {
          ad_user_data: "DENIED",
          ad_personalization: "DENIED"
        },
        events: [
          {
            name,
            params: {
              ...sendableParams(params),
              session_id: session.sessionId,
              engagement_time_msec: session.engagementMs
            }
          }
        ]
      }),
      /* A new tab is often closing as this is sent, and a report is not worth holding it open for. */
      keepalive: true
    }
  );
}

/** Never awaited: a page must not stall because a beacon did. */
export function reportQuietly(event: ReportedEvent) {
  void report(event).catch(() => undefined);
}
