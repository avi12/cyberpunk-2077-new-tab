# Parity matrix: C# companion (`dotnet/`) against the winui-svelte app (`winui/`)

The C# app was removed after this matrix was accepted; it lists what it did

Every user-visible feature and behaviour of the C# app, with the state in the port

- Covered: same behaviour, with the evidence named
- Different: the port deliberately or unavoidably behaves otherwise; the reason is given
- Missing: the port lacks it

Evidence ids: `parity` is `scripts/parity/run.ts` (21 byte-for-byte cases against a sandbox copy of the real
Journeys database), `unit:<file>` is a test under `test/unit`, `it:<file>` is under `test/integration`, `live` is the
built launcher run by hand against a sandbox `LOCALAPPDATA` on 2026-11-14

## Entry points and CLI

| Id    | C# behaviour                                                                         | State   | Evidence                                                                                              |
| ----- | ------------------------------------------------------------------------------------ | ------- | ----------------------------------------------------------------------------------------------------- |
| EP-1  | No argument means the tray                                                           | Covered | `unit:cli-commands`, `unit:standalone-program-entry`, the launcher maps no arguments to `tray`        |
| EP-2  | A first argument that is a `chrome-extension://` origin means host                   | Covered | `parity` host cases, `live` host handshake                                                            |
| EP-3  | `install`, with repeatable `--extension-id`                                          | Covered | `unit:cli-commands` (install prints the five lines and passes every `--extension-id`)                 |
| EP-4  | `uninstall` removes the key and the manifest                                         | Covered | `unit:setup-install`, `it:standalone-launcher`                                                        |
| EP-5  | `status` prints the ten lines and the follow-up hints                                | Covered | `parity` status (normalised only for the sandbox path), `live`                                        |
| EP-6  | `start` hands the tray to the shell, waits for the presence, says so                 | Covered | `unit:cli-commands`, `unit:core-presence`                                                             |
| EP-7  | `stop` asks over the presence pipe and waits for it to end                           | Covered | `unit:cli-commands`, `it:tray-menu` (the stop word ends the tray)                                     |
| EP-8  | `run` is the tray without the icon                                                   | Covered | `unit:cli-commands`                                                                                   |
| EP-9  | `read` and `read-tips` print the answer as indented JSON, UTF-8                      | Covered | `parity` read, read-tips; `live` (7792 and 74450 bytes of real data)                                  |
| EP-10 | `profiles` opens the picker, one window per session                                  | Covered | `it:picker` (a second launch focuses the first), `unit:app-picker`                                    |
| EP-11 | Unknown command prints the list and exits 1                                          | Covered | `parity` unknown-command                                                                              |
| EP-12 | A failing command is logged, reported, exits 1                                       | Covered | `unit:cli-commands`, `unit:setup-report`                                                              |
| EP-13 | Output goes to the parent console, else a message box (a windowed app has no stdout) | Covered | `unit:setup-report`; a redirect counts as a console, so `parity` and `live` read stdout, no box shows |
| EP-14 | Exit codes: 0 for success and for "already running", 1 for a failure                 | Covered | `parity` (exit code compared in every case), `live` (second tray exits 0)                             |

## Native messaging host

| Id   | C# behaviour                                                                   | State     | Evidence                                                                                                                                                                                                               |
| ---- | ------------------------------------------------------------------------------ | --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| NM-1 | One framed request, one framed answer; the answer carries the version first    | Covered   | `parity`, `unit:core-native-message`, `unit:core-host`                                                                                                                                                                 |
| NM-2 | Kinds `version`, `journeys`, `tips`, `watch`; an unknown kind gets the default | Covered   | `parity` host unknown kind, non-string kind, non-object body                                                                                                                                                           |
| NM-3 | Bad frames (empty, malformed, over the limit, negative, truncated, EOF)        | Covered   | `parity` (eight cases)                                                                                                                                                                                                 |
| NM-4 | `profile` in the request picks the profile, a missing one falls back           | Covered   | `parity` host journeys Profile 1, host missing profile                                                                                                                                                                 |
| NM-5 | The watch session answers first, then pushes on change, ends at stdin close    | Covered   | `parity` host watch handshake, `unit:core-watch`                                                                                                                                                                       |
| NM-6 | Journeys and tips ids above 2^53 survive as raw text                           | Covered   | `unit:core-journeys`, `unit:core-payload`                                                                                                                                                                              |
| NM-7 | `isLicensed` in the answer in the Store build only                             | Covered   | `unit:core-payload`, `unit:core-host` (`isStoreBuild`, default off, as the C# free build); the C# Store file only says `true`, and PACKAGING.md says the Store is the paywall and no licence check belongs in the code |
| NM-8 | Edge locked database falls back to a scratch copy                              | Covered   | `unit:core-journeys` (a live database that will not read falls back to a copy)                                                                                                                                         |
| NM-9 | A parse error of the data does not trigger the pointless copy                  | Different | The port fixes a C# defect (DB bug 8), see `parity-plan.md`                                                                                                                                                            |

## Edge data and profile choice

| Id   | C# behaviour                                                        | State   | Evidence                                                                           |
| ---- | ------------------------------------------------------------------- | ------- | ---------------------------------------------------------------------------------- |
| PR-1 | Profiles come from `Local State` `info_cache`, with Journeys only   | Covered | `unit:core-profiles`, `parity` (sandbox has two profiles)                          |
| PR-2 | The newest profile wins when nothing is chosen                      | Covered | `parity` host missing profile                                                      |
| PR-3 | The `profile` file stores the choice; a stale choice is cleared     | Covered | `unit:core-profiles` (settleProfileChoice), `it:picker`                            |
| PR-4 | The profile watch re-settles when profiles change                   | Covered | `unit:core-profiles`; the port also re-arms on a `profile` change (fixes WT bug 5) |
| PR-5 | The presence pipe is the single instance guard and the stop channel | Covered | `unit:core-presence`, `live` (second tray exits 0)                                 |

## Tray

| Id    | C# behaviour                                                                                                                      | State     | Evidence                                                                                                                                                                                                                                  |
| ----- | --------------------------------------------------------------------------------------------------------------------------------- | --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TR-1  | Icon with the display name as tooltip, re-added when Explorer restarts                                                            | Covered   | `it:tray-menu` (icon removed on quit); the standalone tray of winui-svelte owns the `TaskbarCreated` re-add                                                                                                                               |
| TR-2  | Right click or the context key opens the menu                                                                                     | Covered   | `unit:tray-menu`, `it:tray-menu`                                                                                                                                                                                                          |
| TR-3  | A double click opens the picker, a single click does nothing                                                                      | Different | The port opens once per double click; the C# also ran the open on the single click (twice in all, a defect fixed on purpose). Matches Avi's decision                                                                                      |
| TR-4  | Menu rows in order: status (grey), line, Reconnect, Open, Open logs, Start with Windows, line, Version (grey), Author, line, Quit | Covered   | `unit:tray-menu`                                                                                                                                                                                                                          |
| TR-5  | The Open row is bold, and offered only with two or more Edge profiles that have Journeys                                          | Different | The C# showed it greyed with a reason when there was one profile; the port hides the row (Avi's decision, `parity-plan.md`). Bold and the two-profile rule are covered by `it:tray-menu`                                                  |
| TR-6  | Labels are `Reconnect to Edge`, `Version: x`, `Author: Avi`, `Quit`                                                               | Different | The shipped C# on main prints `RECONNECT to Edge`, `VERSION:`, `AUTHOR:` and `QUIT` after commit 946e6fc renamed string literals with the constants (a regression); the port keeps the earlier wording that the C# had before that commit |
| TR-7  | Menu follows the system theme                                                                                                     | Covered   | The standalone tray's `colorScheme: system` replaces the uxtheme calls; not seen with eyes                                                                                                                                                |
| TR-8  | Menu rows carry icons                                                                                                             | Different | The port adds tinted Segoe glyph icons (Avi's request); the C# menu had none                                                                                                                                                              |
| TR-9  | Reconnect runs install, logs, balloons `Reconnected to Edge` or `Could not reconnect to Edge`                                     | Covered   | `it:tray-menu` (Reconnect to Edge)                                                                                                                                                                                                        |
| TR-10 | The first start connects itself when not connected, with a balloon                                                                | Covered   | `it:tray-menu` (the first start connects)                                                                                                                                                                                                 |
| TR-11 | Failure toast text                                                                                                                | Different | The C# said `Could not connected to Edge`; the port says `Could not connect to Edge` (typo fixed)                                                                                                                                         |
| TR-12 | Open logs reveals the file, else opens the folder, else balloons `No logs yet`                                                    | Covered   | `it:tray-menu` (Open logs)                                                                                                                                                                                                                |
| TR-13 | Start with Windows is a checkable row writing the `Run` value; packaged it opens Settings and writes nothing                      | Covered   | `unit:setup-startup`, `it:tray-menu`                                                                                                                                                                                                      |
| TR-14 | Author opens the site, Quit ends the tray, releases presence and removes the icon                                                 | Covered   | `it:tray-menu` (Author, Quit)                                                                                                                                                                                                             |
| TR-15 | Update check two minutes after start, then every six hours, packaged only                                                         | Covered   | `unit:tray-start`, `unit:setup-runtime`                                                                                                                                                                                                   |
| TR-16 | A newer installed version makes the tray hand back to the alias                                                                   | Covered   | `unit:setup-runtime` (`takeOverFromPackage`)                                                                                                                                                                                              |

## Picker window

| Id   | C# behaviour                                                                  | State     | Evidence                                                                              |
| ---- | ----------------------------------------------------------------------------- | --------- | ------------------------------------------------------------------------------------- |
| UI-1 | 620 px wide, at most 900 px high in physical pixels, centred, fixed           | Covered   | `it:picker`; `ProfileWindow.svelte`; the port clamps it to the work area (fixes UI-4) |
| UI-2 | Lists the profiles with Journeys, the choice is written to the `profile` file | Covered   | `it:picker` (choosing writes the profile file, the first row removes it)              |
| UI-3 | A second launch focuses and restores the open window                          | Covered   | `it:picker`                                                                           |
| UI-4 | One profile left shows an InfoBar and the window stays                        | Covered   | `src/ui/ProfileWindow.svelte` (Nothing to choose); `it:picker`                        |
| UI-5 | WinUI visuals (Mica, title bar, theme)                                        | Different | Same WinUI controls through winui-svelte; pixel comparison was not done               |

## Setup, registration and updates

| Id    | C# behaviour                                                                                  | State     | Evidence                                                                                                                                                                                        |
| ----- | --------------------------------------------------------------------------------------------- | --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ST-1  | Manifest in `%LOCALAPPDATA%\Cyber Journeys\host`, key under `HKCU\...\NativeMessagingHosts`   | Covered   | `unit:setup-install`, `unit:setup-registry`, `it:standalone-launcher`                                                                                                                           |
| ST-2  | Manifest allows only the extension id (plus `--extension-id` extras), `type: stdio`           | Covered   | `unit:setup-install`                                                                                                                                                                            |
| ST-3  | Packaged, the host entry is the execution alias, not a path under `WindowsApps`               | Covered   | `unit:setup-install`, `unit:standalone-unpackaged`                                                                                                                                              |
| ST-4  | Connected means: registered here, host file exists                                            | Covered   | `unit:setup-install`; `status` text in `parity`                                                                                                                                                 |
| ST-5  | The registered host is asked its version by running it                                        | Covered   | `unit:setup-registered-host`, `live` (`running host: 0.0.1`)                                                                                                                                    |
| ST-6  | Hand-over from the package to a copy under `%LOCALAPPDATA%\Cyber Journeys\app\<version>`      | Covered   | `unit:setup-runtime`; not run from a real package                                                                                                                                               |
| ST-7  | Other versions of the copy are removed after a hand-over                                      | Covered   | `unit:setup-runtime`                                                                                                                                                                            |
| ST-8  | The log is `companion.log`, rotated at 256 KiB to `.1`, timestamped lines                     | Covered   | `unit:core-log-identity`, `parity` (log lines compared)                                                                                                                                         |
| ST-9  | Identity (name, version, extension id) read from `package.json` and `extension-identity.json` | Covered   | `unit:core-log-identity`, `unit:package-manifest`                                                                                                                                               |
| ST-10 | Store build compile switch                                                                    | Different | The C# has `Licence.Store.cs` behind a build switch; the port reads `isStoreBuild` from `identity.json`, default off. The Store flag is not set by any script, as `dotnet/` never set it either |
| ST-11 | Self-update by the Store                                                                      | Covered   | `unit:setup-runtime`, `unit:standalone-self-update`; the port adds a feed-based update for the standalone build (extra)                                                                         |

## Packaging and the checkout

| Id   | C# behaviour                                                                                 | State               | Evidence                                                                                                         |
| ---- | -------------------------------------------------------------------------------------------- | ------------------- | ---------------------------------------------------------------------------------------------------------------- |
| PK-1 | `bun run journeys` builds, installs and starts from the checkout (`packaging/companion.mjs`) | Covered             | Rewritten to stage `winui/` into `bin/`; `live` run of `node packaging/companion.mjs status`                     |
| PK-2 | `bun run journeys:package` builds the MSIX (`scripts/package-msix.ts`)                       | Covered             | Delegates to `winui/scripts/package-msix.ts`; not run to the end here (needs the SDK `makeappx`)                 |
| PK-3 | One `Application`, two aliases, startup task, capabilities, virtualization exclusions        | Covered             | `unit:package-manifest`                                                                                          |
| PK-4 | Self-contained .NET and Windows App SDK in the package                                       | Different           | The package holds a pinned `node.exe` and declares the Windows App Runtime as a dependency (`docs/packaging.md`) |
| PK-5 | The executable is the app                                                                    | Different           | A launcher executable starts Node; same arguments, same exit code                                                |
| PK-6 | Installer and standalone build                                                               | Different           | The C# had no standalone installer; the port adds a setup exe and a feed (extra)                                 |
| PK-7 | Runs on a real Store install                                                                 | Covered, unverified | The real-machine checklist in `docs/packaging.md` is open; no code is missing                                    |

## Counts

| State     | Rows |
| --------- | ---- |
| Covered   | 56   |
| Different | 11   |
| Missing   | 0    |

Covered includes PK-7, whose evidence is a real Store install that no machine here could give; the Different rows
are decisions of Avi or defects of the C# fixed on purpose, none is a lost feature

## Not verified here

- Tray visuals (menu theme, icons, bold row) and the picker's pixels: the menu model, the callbacks and the process
  behaviour are tested, the drawing was not looked at
- The Store build and the MSIX on a real machine, the installer script and the self-update of the standalone build
- The registry virtualization from a packaged `node.exe`
