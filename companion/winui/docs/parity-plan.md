# Parity plan: Cyber Journeys on winui-svelte replaces the C# companion

The plan the port was built from; `companion/dotnet` and the parity script were removed once the port was accepted, git history before the removal holds them

Goal: the Node + winui-svelte app does exactly what `companion/dotnet` does, so a
Store user who updates sees and gets the same behaviour; the C# build stays in
`companion/dotnet` as the fallback until a real machine confirms parity

Source of truth for every behaviour: the C# under `companion/dotnet/src`, read
line by line; three audits (entry points and UI, native messaging and data,
setup and packaging) gave the ids used below (EP, TR, MT, UI, NM, DB, WT, PR, JS,
SU, ST, HM, ID, PK)

## Shape

One Node process family, the same one any-stt uses (`C:\repositories\avi\any-stt\winui`
is the template for the layout, the lint setup and the packaging)

| Mode (argv)                                                                   | What runs                                                                                                                                     |
| ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| none, or `tray`                                                               | the resident tray: `createStandaloneTray` (native popup menu, one `defineMenu` model), the presence pipe, the profile watch, the update watch |
| `chrome-extension://...` or `host`                                            | the native messaging host: one framed request, one framed answer (or the watch session)                                                       |
| `profiles`                                                                    | the picker window, a process of its own that opens on demand (Svelte, `Window`)                                                               |
| `install`, `uninstall`, `status`, `start`, `stop`, `run`, `read`, `read-tips` | the CLI, same output text as `Program.cs`                                                                                                     |

The tray never loads WinUI; the picker is the only process that does

## Decisions already taken

- Menu and window text, ids, order and enabled state are copied exactly (TR-6 to TR-14, UI-6, UI-8)
- The popup menu follows the system theme: the standalone tray's `colorScheme: system` replaces the uxtheme ordinals (MT-1)
- The tray menu is the C# one: status line (greyed), Reconnect to Edge, the profiles row, Open logs, Start with Windows, Version (greyed), Author: Avi, Quit
- The menu lines get icons (Avi's request, like any-stt): Segoe Fluent glyphs tinted to the menu theme, drawn through the `menuIcons` extra, from `assets/tray/*.png` (status, reconnect, open, logs, startup, version, author, quit)
- The window is 620 px wide and at most 900 px high **physical** pixels as before (`sizeUnit="physical"`), auto height, centred in the work area, not resizable, not maximizable
- The Store build is the one reproduced for `isLicensed` only if `StoreBuild` is on; the free build adds nothing (NM-7, SU-14); the port reads the same switch from `package.json`/build constants, default off
- `node:sqlite` replaces `winsqlite3`; journeys and tips arrays are passed through as raw text slices where the C# did (JS-6), so integers above 2^53 survive
- Presence is a named pipe `\\.\pipe\com.avi12.cyber_journeys.presence` with the one-word protocol of PR-2; the named event `Local\...started` becomes a poll (PR-6)

## Deliberate differences from the C# (bugs the audits found, fixed in the port)

| C# behaviour                                                                                                                                        | Port                                                                                                                                                                                                                                                                |
| --------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| a left click runs `OpenProfiles` twice (click and double click, TR-5)                                                                               | once                                                                                                                                                                                                                                                                |
| failure toast and log read "Could not connected to Edge" (TR-14)                                                                                    | "Could not connect to Edge" and "could not connect to Edge on startup"                                                                                                                                                                                              |
| a truncated `\u` escape in a request crashes the host with no answer (bug 1)                                                                        | `JSON.parse` fails, the default request is used                                                                                                                                                                                                                     |
| `Presence.Hold` before the hidden window exists loses an early stop (TR bug 7)                                                                      | the stop handler exists before the pipe listens                                                                                                                                                                                                                     |
| the picker re-centres on every rebuild, jumping a moved window (UI-4)                                                                               | centred once, then fitted to its content in place                                                                                                                                                                                                                   |
| the picker window can overflow a small work area (UI-4)                                                                                             | clamped to the work area                                                                                                                                                                                                                                            |
| the watch does not follow a profile change to the new directory (WT bug 5)                                                                          | the watchers are re-armed when the `profile` file changes                                                                                                                                                                                                           |
| a parse error of `journeys_data` triggers the pointless copy (DB bug 8)                                                                             | only an open or read error falls back to the copy                                                                                                                                                                                                                   |
| the Free build prints "not checked - free build"                                                                                                    | unchanged                                                                                                                                                                                                                                                           |
| the picker is offered greyed with a reason, and a click shows the balloon `Nothing to choose` when Edge has one profile with Journeys (TR-7, TR-11) | the picker is reachable only with two or more profiles (Avi's decision): the tray row is hidden, a left click does nothing, the `profiles` command exits 0 without a window; an open picker whose machine drops to one profile still shows its InfoBar until closed |

Everything else, including odd-looking texts (the trailing full stop in the picker's InfoBar that the balloon lacks, UI-6), is kept

## Profiles changing while the app is up (Avi's decisions)

- The picker never closes because a profile was deleted: with one profile left its InfoBar opens, the stored choice is cleared so the automatic option is in force, and the window stays
- A profile added while the picker is open appears in the list with an animation (`AddDeleteThemeTransition` and `RepositionThemeTransition` on the list), and the InfoBar closes when there are two or more
- The tray menu reads the profiles every time it opens, so its Open row appears when a second profile is added and disappears when one is deleted, with no restart; the left click follows the same rule

## Contracts between the modules (names and shapes are fixed so the work can run in parallel)

All under `winui/src`, ESM, named exports, no default exports; paths are Windows paths; every module that touches the machine takes its dependencies as options so tests use temp folders and fakes

### `core/` (Wave 1, agent A)

```ts
// identity.ts
export const IDENTITY: { appName: string; displayName: string; hostName: "com.avi12.cyber_journeys";
  hostAlias: "cyber-journeys-host.exe"; appDataFolder: "Cyber Journeys"; hostFolder: "host";
  authorUrl: "https://avi12.com"; version: string; extensionId: string; isStoreBuild: boolean };
export function appDataDirectory(env?: NodeJS.ProcessEnv): string;       // %LOCALAPPDATA%\Cyber Journeys
export function aliasPath(alias: string, env?): string;                  // %LOCALAPPDATA%\Microsoft\WindowsApps\<alias>
// log.ts
export function writeLog(message: string, options?: { directory?: string; now?: () => Date }): void;
export function logFilePath(directory?: string): string;                 // never throws; rotation at 256 KiB
// edge-paths.ts / edge-profiles.ts / profile-choice.ts / profile-watch.ts
export interface EdgeProfile { directory: string; name: string }
export function resolveProfile(options: { requested: string; fileFor(profile: string): string; userData?: string; choice?: () => string }): { profile: string; path: string } | undefined;
export function profilesWithJourneys(options?): EdgeProfile[];
export function isChoosable(profiles: readonly EdgeProfile[]): boolean;
export function readProfileChoice(directory?: string): string;
export function writeProfileChoice(profile: string, directory?: string): void;
export function clearProfileChoice(directory?: string): void;
export function settleProfileChoice(profiles: readonly EdgeProfile[], directory?: string): string;
export function watchProfiles(onChanged: () => void, options?): { close(): void } | undefined;   // 400 ms trailing debounce
// payload / reads
export function readJourneys(profile: string, options?): Answer;         // Answer = the framed JSON text, member order as NM-7/NM-8
export function readTips(profile: string, options?): Answer;
export function newestSnapshotTime(profile: string, options?): bigint;   // 0n on any failure
export function tipsCachedAt(profile: string, options?): number;
// native-message.ts
export function frame(json: string): Buffer;                             // 4-byte little-endian length + UTF-8
export function readFirstMessage(stream: Readable, limit?: number): Promise<string | undefined>;  // undefined on EOF, bad or over-limit length
// host.ts
export function runHost(options: { stdin: Readable; stdout: Writable; presence: PresenceClient; ... }): Promise<number>;
// presence.ts
export function createPresence(options?: { pipeName?: string }): { hold(onStop: () => void): Promise<boolean>; release(): void; isRunning(): Promise<boolean>; ask(word: "version" | "pid" | "stop"): Promise<string>; requestStop(): Promise<boolean>; waitUntilRunning(isRunning: boolean): Promise<boolean>; waitUntilStarted(portClosed: AbortSignal): Promise<boolean>; runningProcess(): Promise<number | undefined> };
// watch.ts
export function runWatch(options): Promise<number>;                      // the watch session of NM-9 to WT-13
```

### `setup/` (Wave 1, agent C)

```ts
export function perform(options?: { extraExtensionIds?: string[]; env?; registry?: Registry; fs? }): InstallState;
export function tryPerform(options?): { ok: true; detail: string } | { ok: false; detail: string };
export function remove(options?): void;
export function readInstall(options?): InstallState;                      // isInstalled, registeredManifestPath, hostEntry, isPackaged, manifestPath, extensionId, describe()
export function askRegisteredHostVersion(manifestPath: string, options?): Promise<{ version: string } | { error: string }>;
export function isStartWithWindowsEnabled(options?): boolean;
export function setStartWithWindows(isEnabled: boolean, options?): boolean;
export const isStartManagedByWindows: () => boolean;
export function installedVersion(options?): Promise<string>;              // runtime.ts: hand-over and take-over of the Store package
export interface Registry { readDefault(key: string): string | undefined; setDefault(key: string, value: string): void; deleteKey(key: string): void; readValue(key: string, name: string): string | undefined; setValue(...): void; deleteValue(...): void }
```

The real `Registry` writes `HKCU` through the same mechanism any-stt's `src/host/registry.ts` uses (read it first, and check its virtualization findings, NA-3)

### `tray/` and `ui/` (Wave 1, agent B)

```ts
export function startTray(options: { presence; install; startup; profiles; openPicker(): void; log; shell; quit(): void; ... }): { remove(): void };
export function createTrayMenu(context): MenuItem[];                     // defineMenu, labels as TR-6
// ui/: ProfileWindow.svelte (+ components), window entry for the `profiles` mode
```

### `main.ts` and the CLI (Wave 2)

`main.ts` = `Program.cs`: mode detection (EP-1), the CLI texts (EP-2 to EP-12), `profiles` single instance (EP-13, EP-14), `report.ts` (console or message box)

## Rules for every workstream

- Hard safety rules: nothing writes the real `HKCU\Software\Microsoft\Edge\NativeMessagingHosts` key, the real `Run` key, `%LOCALAPPDATA%\Cyber Journeys` or Edge's profile folders in a test (temp folders and an in-memory `Registry`); no `install`, `start` or `tray` run against the real machine without the lead; never kill a process by name; no pushing; no commits by agents
- Style: Google TypeScript plus the rules in `winui/CLAUDE.md` (full words, `is/has/can/should` booleans, early returns, named conditions, no `any`, no assertions, no em dash, minimal comments, 2+ parameters take one destructured object)
- Own files only; anything outside the list goes back to the lead as a note
- A unit test for each behaviour id; fixtures are small hand-made files (a tiny SQLite file built by the test with `node:sqlite`, a fake `Local State`)
- Agents run only their own tests, `bun run check`, and `eslint`/`oxlint` on their files; the lead runs the full `bun run lint`

## Order

1. Audits (done). 2. Wave 1: core, setup, tray and picker in parallel. 3. Wave 2: `main.ts`, CLI texts and integration; packaging (launcher, manifest, Node pin, hand-over); a parity check that runs both builds on the same inputs and diffs `read`, `read-tips`, `status` and the host answers. 4. Real-machine checklist for what only Avi's desktop can confirm (registry virtualization from a packaged `node.exe`, the Store, the startup task, Edge spawning the host through the alias)

## Deliberate differences from the C# app

- `uninstall` also removes the `Run` value of an unpackaged build (the C# app left it); a packaged build never wrote one
- a payload carries `identity.json` and `variant.json` beside the launcher, because a package has no repository around it to read `package.json` from; the standalone variant is not an MSIX but a per-user install of `app-x.y.z` folders that updates itself (`docs/standalone.md`)
- the console check counts a pipe as reachable, so `status | more` prints instead of opening a message box (`fstat` reports a Windows pipe as neither file nor FIFO)
