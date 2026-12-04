import { browser } from "#imports";
import { z } from "@/lib/validation/zod";

/*
 * No browser API exposes the profile's name (`identity.getProfileUserInfo` only gives an email), so
 * Google is asked via `launchWebAuthFlow`, which needs no `oauth2` key (unsupported on Edge).
 * The ID token comes straight back on the redirect: redeeming an authorization code would need a
 * client secret, and anything inlined into a published extension is public. The signature goes
 * unverified because the name only pre-fills a field the reader can edit. Nothing is stored.
 */

const CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID;

export const IS_GOOGLE_ACCOUNT_CONFIGURED = Boolean(CLIENT_ID);

const AUTHORIZE_URL = "https://accounts.google.com/o/oauth2/v2/auth";

/** `openid` mints an ID token; `profile` puts a name inside it */
const SCOPES = ["openid", "profile"];

const claimsSchema = z.object({
  aud: z.string(),
  nonce: z.string(),
  given_name: z.string().optional(),
  name: z.string().optional()
});

/** A name outside ASCII only survives a real UTF-8 decode of the base64url payload */
function claimsFromIdToken(idToken: string) {
  const [, payload = ""] = idToken.split(".");
  const base64 = payload.replaceAll("-", "+").replaceAll("_", "/");

  try {
    const bytes = Uint8Array.from(atob(base64), character => character.charCodeAt(0));

    return claimsSchema.safeParse(JSON.parse(new TextDecoder().decode(bytes)));
  } catch {
    return null;
  }
}

/** Null for a closed window, a refused consent or a bad token */
export async function googleAccountName() {
  const state = crypto.randomUUID();
  const nonce = crypto.randomUUID();
  const redirectUri = browser.identity.getRedirectURL();

  const url = `${AUTHORIZE_URL}?${new URLSearchParams({
    client_id: CLIENT_ID,
    redirect_uri: redirectUri,
    response_type: "id_token",
    scope: SCOPES.join(" "),
    prompt: "select_account",
    state,
    nonce
  })}`;

  const redirectUrl = await browser.identity
    .launchWebAuthFlow({
      url,
      interactive: true
    })
    .catch(() => null);
  if (!redirectUrl) {
    return null;
  }

  const redirectParameters = new URLSearchParams(new URL(redirectUrl).hash.slice(1));
  const idToken = redirectParameters.get("id_token");
  // `state` proves this answers the request just made, not one injected into it
  const isInvalidCallback = !idToken || redirectParameters.get("state") !== state;
  if (isInvalidCallback) {
    return null;
  }

  const parsed = claimsFromIdToken(idToken);
  // `nonce` ties the token to this request, `aud` to this extension's client
  const isInvalidToken = !parsed?.success || parsed.data.nonce !== nonce || parsed.data.aud !== CLIENT_ID;
  if (isInvalidToken) {
    return null;
  }

  return parsed.data.given_name ?? parsed.data.name ?? null;
}
