# Cyberpunk 2077 New Tab

Jack into Night City on every new tab: a neon HUD, arranged your way

![Chrome Web Store users](https://badgen.net/chrome-web-store/users/loeholjgiahjakohgpmglbhlfkhegccp?label=Chrome%20Web%20Store%20users&icon=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyBmaWxsPSIjNDI4NUY0IiByb2xlPSJpbWciIHZpZXdCb3g9IjAgMCAyNCAyNCIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48cGF0aCBkPSJNMTIgMEM4LjIxIDAgNC44MzEgMS43NTcgMi42MzIgNC41MDFsMy45NTMgNi44NDhBNS40NTQgNS40NTQgMCAwIDEgMTIgNi41NDVoMTAuNjkxQTEyIDEyIDAgMCAwIDEyIDB6TTEuOTMxIDUuNDdBMTEuOTQzIDExLjk0MyAwIDAgMCAwIDEyYzAgNi4wMTIgNC40MiAxMC45OTEgMTAuMTg5IDExLjg2NGwzLjk1My02Ljg0N2E1LjQ1IDUuNDUgMCAwIDEtNi44NjUtMi4yOXptMTMuMzQyIDIuMTY2YTUuNDQ2IDUuNDQ2IDAgMCAxIDEuNDUgNy4wOWwuMDAyLjAwMWgtLjAwMmwtNS4zNDQgOS4yNTdjLjIwNi4wMS40MTMuMDE2LjYyMS4wMTYgNi42MjcgMCAxMi01LjM3MyAxMi0xMiAwLTEuNTQtLjI5LTMuMDExLS44MTgtNC4zNjR6TTEyIDE2LjM2NGE0LjM2NCA0LjM2NCAwIDEgMSAwLTguNzI4IDQuMzY0IDQuMzY0IDAgMCAxIDAgOC43MjhaIi8%2BPC9zdmc%2B)\
![Firefox Add-ons users](https://img.shields.io/amo/users/cyberpunk-2077-new-tab@avi12.com?color=white&label=Firefox%20Add-ons%20users&style=flat-square&logo=firefoxbrowser)

[Get complimentary Cyberpunk themes here](https://github.com/avi12/cyberpunk-2077-themes)

A ground-up rebuild of the [Cyberpunk 2077 Themed Homepage][original] extension on **WXT + Svelte 5**,
matching the original's visuals while replacing its React/Tailwind/dnd-kit stack.

[original]: https://chromewebstore.google.com/detail/cyberpunk-2077-themed-hom/dccdlniomlefbafjbonkmdnncabjenbk

<img width="1654" height="1003" alt="image" src="https://github.com/user-attachments/assets/06a0fce7-4a8c-4055-94ea-a0ead4a02464" />

## Getting started

```bash
cp .env.example .env         # then fill in the two VITE_GOOGLE_* keys
bun install
bun run ext:dev          # Chrome, with HMR (interactive terminal)
bun run ext:dev:hmr      # dev server that keeps one browser open, CDP on :9223 (-b edge | -b firefox)
bun run ext:sideload     # open the built extension without a dev server
bun run ext:build        # production build into .output/
bun run ext:zip          # store-ready zip
bun run icons:generate   # re-render src/public/icon/*.png from scripts/cyberpunk-logo.ico
```

`.env` holds the OAuth client behind [the greeting's name button](#google-account-name),
and it is the same in every build - the extension id is pinned, so one client covers dev and the
store alike. `.env.example` says what to register it against. Everything else the extension needs is
in the repo.

`ext:dev:hmr` exists because `wxt` shuts down when its stdin closes, which kills the browser the
moment a detached run rebuilds. It holds that pipe open and opens the browser itself, so an edit
hot-updates the open tab and the browser is never restarted - and the debugging port lets the
chrome-devtools MCP drive the same window. Firefox cannot be served, so there every save is a build:
a component is swapped into the open page, other changes reload the page, and a background or
manifest change reloads the add-on. Chrome and Edge share the debugging port, so run one of the two
beside Firefox.

The dev server needs [Rust](https://rustup.rs) besides Bun and Node: [dev-server](dev-server) is the
library (watching, the loops, the Firefox protocols) and [tools](tools) the binary that runs it, both
adapted from the same author's youtube-downloader (originally under Apache License 2.0).

Quality gates:

```bash
bun run lint             # oxlint (logic) -> eslint --fix (style) -> oxlint (gate)
bun run stylelint
bun run svelte:check
bun run fallow           # dead code, duplication, complexity
bun run dev-server:test  # and tools:test, after a change to the dev server
```

## Browsers

Two builds, not three: Chrome and Edge install the Chromium one, Firefox has its own. Both are MV3,
and `manifestVersion: 3` in `wxt.config.ts` is what guarantees it: `wxt` still defaults Firefox to
MV2, so saying it once there is what keeps a command from quietly building something this project
does not ship.

Opera is not a target, and cannot be. It refuses `chrome_url_overrides` outright - the key is
whitelisted per extension id, and an id that is not on the list gets _"'chrome_url_overrides' is not
allowed for specified extension ID"_. Opera staff [say so on their own forum][opera-block], renaming
the key to `startpage` hits the same block, and the extension installs there and then does nothing
while Speed Dial keeps the new tab. Measured: developer mode, the pinned `key` and a keyless copy all
change nothing.

The one technique that works is redirecting `chrome://startpage/` from the background, which is what
FVD Speed Dial does and what [Opera intends to close][opera-fvd]. It would also cost `tabs` as a
required permission, and there is a single Chromium zip - so an install warning added for Opera is
one Chrome and Edge readers see too. Not worth it for a browser whose vendor is closing the door.

`bun run ext:sideload --opera` still launches it, because a local browser to check the Chromium build
against costs nothing.

[opera-block]: https://forums.opera.com/topic/20490/using-chrome_url_overrides-for-extension
[opera-fvd]: https://forums.opera.com/topic/33784/fvd-speed-dial-new-tab-page/29

## Permissions

Seven, the same seven on Chromium (Chrome and Edge) and on Firefox, and each backs one feature:

| Permission         | Why                                                                  |
| ------------------ | -------------------------------------------------------------------- |
| `search`           | the "Default" search option runs the browser's own configured engine |
| `topSites`         | seeds the netlinks grid on first run                                 |
| `geolocation`      | the weather's location, whenever it is following this device         |
| `storage`          | every setting, and the backup you can keep in your browser account   |
| `unlimitedStorage` | lifts the cap on IndexedDB, where a background you upload lives      |
| `identity`         | "Use Google account" fills the greeting in with your real first name |
| `scripting`        | types a finished prompt into the tab the compose button opened       |

`identity` is there on Firefox too, because all three browsers implement `launchWebAuthFlow`, which
is the whole of how it is used - see "Google account name". `identity.email` is on neither engine.

Everything **optional** is asked for at the moment a feature needs it, never at install:
`nativeMessaging` if you link the companion that reads Copilot Journeys and tips, `tabs` and
`history` for the tips that ask about your own reading, and `claude.ai` and `copilot.com` to finish a
prompt off at its destination. Every one of them is Chromium-only: the companion is Edge on Windows
only, and the script that types a prompt is not built for Firefox at all - so the Firefox build
declares just `api.msn.com`, for Bing's weather (its CORS header only admits `*.msn.com`), and a Chromium install that never sends a prompt or links the app
sees no prompt of its own.

The weather's optional origins are ticked in the terminal panel. `api.msn.com`, on both builds, is
Bing's weather: Chromium's fallback behind Google and Firefox's only source, and it shows none until
it is granted. Chromium also offers `google.com`, for Google's own reading - see
[How it differs from the original](#how-it-differs-from-the-original).

### Permanent extension id

The Chromium manifest carries a `key`, so the extension id is the same everywhere - unpacked, packed
as a CRX, or installed from a store. Without it the id is a hash of whatever folder the extension was
loaded from, and the Journeys companion has to name an origin that would then differ on every
machine.

That key is the **Chrome Web Store's own** for this item, copied from the listing's Package page, so
the id it pins is the published one: `loeholjgiahjakohgpmglbhlfkhegccp`. It lives in
`extension-identity.json`, which is the one place both the manifest and the companion read it from -
so a build on this machine and a download from the store are one extension to anything naming an
origin. There is no key to mint: its private half is the store's, and nothing here signs a CRX.

Firefox has an id of its own in `browser_specific_settings`, for a different reason: it keys
`storage.sync` to the add-on id, so a build without one has no account area to back settings up to.

### Copilot Journeys (Edge on Windows 11)

Edge works out where your browsing is heading and writes the resulting cards into its own profile as
plaintext JSON - a feature it then only renders in some regions. The new tab shows them anyway, in
its own colours: title, summary, the sites the card was drawn from, and a button that opens Copilot
with the prompt Edge generated for it.

An extension cannot read a browser profile file, so the reading is done by a separate app that
answers over native messaging - [Cyber Journeys](https://apps.microsoft.com/detail/9PL9NRMWFT3R),
a paid Microsoft Store add-on, closed source and kept in a private repository of its own. It needs
Windows 11 - the Store package's floor is 24H2 (`10.0.26100.0`), the oldest Windows 11 still
serviced when Edge shipped Journeys - and the new tab says so where it cannot run rather than
offering it.

The extension is complete without it: the section only exists on Edge for Windows, it can be
switched off like any other display element, and until someone presses **Get the app** nothing is sent
to the app at all - after that, with the app absent it is one line saying so, one that fills itself
in a few seconds after the app arrives, with nothing reloaded or restarted.

The native call is made by the background script rather than the new tab, because `nativeMessaging`
is optional: a page that was already open when the permission is granted never receives the matching
API binding, while the background worker is restarted whenever permissions change.

Reading the cards afresh means snapshotting a database of tens of megabytes and takes about a quarter
of a second, which is long enough to watch, so the answer is cached for an hour. The section is on the
page as it opens rather than dropping in afterwards: placeholder cards hold the row the real ones
will occupy, so nothing below the section moves when they arrive. The first tab guesses that row
from type metrics and grows into the difference; every tab after it reserves the row the cards
actually came out at, remembered at the width it was measured, and moves nothing at all.

### Copilot tips (Edge on Windows 11)

The second card family on Edge's own new tab, and structurally the opposite of a journey: not
generated for you, but one catalogue of about 130 prompt ideas that Microsoft ships to everybody and
Edge caches under the same profile. The companion reads that file too - a `JSON.parse` rather than a
database snapshot - and the section is the same one the journeys use, with the tip's category where
a journey lists the sites it was drawn from.

Edge deals three tips from three different categories and moves on to another three on every call,
reshuffling when the browser restarts, so which ones you see depends on how many tabs you opened.
Here the same deal is made once a day: three categories from the day's place in the catalogue, and
one tip further into each category every time the categories have all been through, which walks the
whole catalogue without ever repeating a category within a day.

Both families come through the one app, so the one line about reaching it is shared: it sits above
both sections, said once, and neither section appears until it has something to show.

Windows only, for now, and it is the app rather than the extension that decides that: it reads files
Edge writes under a Windows profile and it ships as a Windows package. **macOS support is planned.**
Until it lands the section is simply absent for a reader on macOS rather than sitting there empty,
and nothing else in the extension waits on it - every other browser and platform gets the same new
tab, minus this one section.

### Hover sounds

A card answers the cursor with the game's own menu, synthesised rather than sampled. `ui_menu_hover`
is 68ms with no attack in it at all: 145Hz carries 60% of the energy, a pair at 5672Hz and 5906Hz
carries the rest, and the 234Hz gap between those two beats about four times across the sound, which
is the shimmer you hear. `ui_menu_onpress`, which a click gets, is the opposite - no low end
whatsoever, an inharmonic cluster from 2.4kHz to 3.9kHz, and a noise tail that outlasts the tone.

Both are oscillators and a table of frequencies. Every number was measured off the game's files and
none of the audio is shipped: it is CDPR's, and a handful of sines is not. Rendered back through the
same Web Audio graph, each partial lands within 1dB of the original's.

The section in the terminal panel is a switch, not a mixer. Sounds are on or off.

The first sound of a page waits for its first click either way: a page nobody has touched is not
allowed to make one.

### Google account name

No browser API hands over a name:
[`identity.getProfileUserInfo`](https://developer.chrome.com/docs/extensions/reference/api/identity#method-getProfileUserInfo)
answers with an email address and an account id, and that is the whole of it - the Chromium team has
[said the same](https://groups.google.com/a/chromium.org/g/chromium-extensions/c/QN_wvxn5Aiw) about
reading the profile name. Reading a name back out of the address only works when the address happens
to hold one: `jane.doe@...` does, `cyberwolf99@...` does not, and no amount of splitting and
capitalising fixes the second case.

So "Use Google account" asks instead.
[`identity.launchWebAuthFlow`](https://developer.chrome.com/docs/extensions/reference/api/identity#method-launchWebAuthFlow)
opens Google's account chooser and Google answers with the real `given_name`. This is the OAuth door
that needs no `oauth2` manifest key - the key Edge has never supported - and Firefox implements it
too, so for the first time all three browsers answer the same way.

On top of it runs the flow [RFC 8252](https://datatracker.ietf.org/doc/html/rfc8252) and OAuth 2.1
ask for: authorization code with PKCE, `state` against CSRF, `nonce` against a replayed ID token. The
code is redeemed at the token endpoint over TLS, which is what lets the ID token be read without
verifying its signature - one arriving through a redirect fragment would have to be.

`VITE_GOOGLE_CLIENT_ID` and `VITE_GOOGLE_CLIENT_SECRET` live in `.env`, and both are inlined
into the bundle. That is inherent rather than sloppy: an extension is a public client, and Google's
Web application type requires the secret at the token endpoint even alongside PKCE. What binds the
flow is the pair of redirect URIs, which only this extension can be sent to. `src/env.d.ts` types
both keys, so a typo is a build error rather than an `any`.

What is deliberately absent is storage. The grant buys one claim: the ID token is checked against the
request's `nonce` and read for `given_name`, the access token is handed straight back to Google's
revoke endpoint, and neither is written anywhere. Nothing but the name is kept. The manifest asks for `identity` and not `identity.email`, so the install shows no "know your
email address" warning.

The button fills the field - a `given_name` is a first name, and if you would rather be called
something else it is one keystroke away. There is nothing to save: the field is the setting, and the
greeting follows it as you type, falling back to `V` while it stands empty.

No host permissions at install. allorigins, bigdatacloud and ipwho all answer with
`Access-Control-Allow-Origin: *`, and an extension page follows ordinary CORS. Every origin declared
anywhere is optional: `api.msn.com` for Bing's weather on both builds, and on Chromium only
`google.com` and the two a finished prompt can be typed into.

## Layout

A feature is one folder, and its markup lives beside the logic that feeds it - there is no parallel
`components/` tree to keep in step.

```
src/
  app.css                  reset, theme tokens, cross-component effects (glitch, scan lines, tooltip)
  controls.css             shared control primitives (dialogs, inputs, buttons, option tiles)
  entrypoints/
    background.ts          topSites, default-engine search, the companion call - @webext-core/messaging
    compose.ts             typed into Claude or Copilot to finish a prompt off; not built for Firefox
    newtab/                the page itself
  features/
    weather/               where the reader is, the open API that reads the sky, Night City's fallback
    companion/             the app the two Copilot card families are read through, and the page's state
    journeys/              Edge's generated cards: their shape, and where they exist at all
    tips/                  Edge's cached prompt catalogue, and the day's three out of it
    compose/               the destinations a prompt can be sent to, and the origin each one costs
    netlinks/              the grid, its categories, the icon picker, and the file/account transfers
    widgets/               the RSS, task and scratch pad cards, and the panel that orders them
    terminal/              the display panel's sections: background, colours, sound, tab identity
    settings/              the settings snapshot, out to a file and into the browser account
    ...                    clock, quotes, search, identity, page background, capture, about
  ui/                      what every feature draws with: modal, panel section, toggles, backup
  lib/
    storage/               zod schemas -> defaults -> wxt/storage items -> a rune-backed store
    analytics/             GA4 over the Measurement Protocol, and the three ways to be counted out
    sortable.ts            one pointer-driven reorder action, shared by all three drag lists
    sound.ts               the menu's hover tick and press, synthesised from measurements
    ...                    fetch, zod, colour, motion, permissions, view transitions, glitch
  assets/icons/            one lucide glyph per .svg, imported ?raw and coloured by currentColor
  public/
    icon/                  the toolbar/store PNGs and the terminal glyph the tab favicon uses
scripts/
  cyberpunk-logo.ico       the brand mark, the one source every icon size is scaled from
  generate-icons.mjs       renders src/public/icon/*.png from cyberpunk-logo.ico
  browser.mjs              ports, kept profiles and the web-ext launch every tool opens a browser with
dev-server/                the dev server's library: watcher, loops, reload channel, BiDi
tools/
  src/                     the `devtool` binary behind `ext:dev:hmr`
  assets/                  its Node side: browser host, build worker, Firefox's component swap
companion/                 the paid Store app that reads Edge's journeys and tips (its own README)
```

### Reduced motion

The page is built out of things that move: labels tear, borders glitch, a headline breathes, a
panel grows out of its button. A reader who has asked their system for less motion gets none of it.

One rule in `app.css` does that, under `prefers-reduced-motion: reduce`, rather than a list of the
selectors that animate - a list has to be extended every time something new moves, and had already
fallen behind. Animations and transitions are cut to a millisecond rather than removed outright, so
a popover and a dialog still get the discrete transition that opens and closes them; they simply
arrive whole. The drag reorder makes the same check in JavaScript and drops a card straight into
its slot.

### How it differs from the original

- **No Tailwind.** The original themed itself with roughly 120 `!important` overrides per theme. Here
  one custom-property set on `.cyberpunk-container` is the source of truth and each alternate theme
  redefines only the tokens that differ. Two effects (`border-glitch`, `hover-glitch`) genuinely vary
  in step count between themes and keep per-theme keyframes.
- **No `@dnd-kit`.** The category list, each bookmark grid and the widget list are the only drag
  targets, and they only need reordering - `lib/sortable.ts` covers all three in ~180 lines.
- **Semantic HTML.** `<main>`, `<nav>`, `<section>`, `<article>`, `<blockquote>`/`<cite>`,
  `<time datetime>`, `<dialog>` for modals and `<details>` for the Terminal Display sections, in
  place of the original's divs and hand-rolled overlays.
- **Netlinks seed from `chrome.topSites`** on first run instead of six hardcoded example bookmarks.
  Sites keep the lucide-glyph look via a domain-to-icon table rather than fetching real favicons.
- **Closed value sets are enums** (`ColorTheme`, `ScanLinesMode`, `WidgetType`, `BackgroundMediaType`,
  `SearchEngineId`, `BookmarkCategory`), and their string values are the persisted contract. They sit
  in `lib/storage/schema.ts` beside the zod schema of every stored shape, which is where the types
  come from too - so the check an imported file has to pass is the one the compiler already enforces,
  never a second description of it. Import is all or nothing and names the key it choked on, and
  display preferences carry their defaults in the schema, so a file that predates an element still
  reads and that element comes back on.
- **Storage is `wxt/storage`**, so it is async; `lib/storage/settings.svelte.ts` wraps it in runes so
  components still read and write synchronously. The tab title is mirrored into `localStorage` purely
  as a paint-time cache, since extension storage cannot answer before the first frame.
- **Settings back up to the browser account.** The original could only write a file. System Settings
  still exports one, and now also puts the same snapshot in `storage.sync` on request, so a reinstall
  or a second machine picks it up with nothing to carry. That area holds about 100KB, and 8KB per
  value, so the snapshot goes in as numbered slices with one record saying how many there are and
  when they were taken. Only ever on request: a mirror that followed every change would spend the
  area, and the browser's hourly write allowance, on typing in the scratch pad.
- **The weather follows the device by default, and your connection when the device will not say.**
  The original shipped San Francisco's coordinates under the name "Night City" and only ever moved if
  you typed new ones. Here the widget reads the device position through the extension's own
  `geolocation` permission on each load and stores nothing. A device that cannot place itself - a
  hardened Firefox, a machine with no radios, a browser you said no to - is answered by asking
  ipwho.is where your connection is, which is a town rather than a spot and costs no permission,
  since the weather is the same across a town either way. The panel says which of the two the reading
  came from, because a connection follows a VPN and a device does not. Its location line opens a form
  holding the two sources side by side: "Follow my location" keeps reading the device, and confirming
  a latitude and longitude pins those instead. Whichever one the widget is reading is lit and the
  other is dimmed, though both stay usable; a stored location _is_ the override, so following the
  device again clears it.
- **The sky comes from Google where it can, and Bing's weather otherwise.** Google's block is only in
  the markup when the request goes out as a signed-in browser carrying its cookies. A fresh profile,
  cleared cookies, a container tab or any Firefox has no such jar, so those readers got a 92KB
  script-only shell with no weather in it and no way to tell. Bing's weather (MSN's service, which
  draws bing.com's weather card) answers every browser the same way, needs no cookies, and takes a
  latitude and longitude
  rather than a place name - so coordinates typed straight into the panel have a forecast now, which
  under Google they never did, since a search could only be run on a name. Where a reading still
  cannot be had the widget says which way it came up empty and keeps the town it found; Night City's
  invented sky is left for the one case where nothing placed the machine at all.
- **No world clock, and no hand-written AM/PM.** The header clock is the only clock, and `Intl`
  formats it - which day period the locale uses, and whether it has one at all - as it formats the
  temperature's degree sign and unit. A fresh install starts on whatever hour cycle the locale
  reports; the toggle still overrides it.
- **Dropdowns are popovers.** The engine list, the icon pickers and the Terminal Display panel use
  `popover="auto"` with CSS anchor positioning, so opening, Escape and click-outside dismissal come
  from the browser instead of a document-level listener.

Custom background image/video blobs still live in IndexedDB under the original's database name, so an
existing user's uploaded background survives the switch.

## Licence

GPL-3.0-or-later. See [LICENSE](LICENSE).

The companion app is not in this repository and is not under this licence. It is a separate,
closed-source program sold through the
[Microsoft Store](https://apps.microsoft.com/detail/9PL9NRMWFT3R), and the two talk over Chromium's
[native messaging](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging):
separate processes, exchanging one small JSON object over stdio. That boundary is deliberate and it
is what keeps them separate works rather than one combined program.

The extension is complete without it. With the app absent the new tab shows one line where the
Copilot cards would be, and nothing else about the page changes - so everything in this repository
builds, runs and is useful on its own.
