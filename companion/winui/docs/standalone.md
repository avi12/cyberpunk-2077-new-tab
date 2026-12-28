# The standalone variant

Cyber Journeys ships two builds from one payload (the launcher,
`runtime\node.exe`, `dist-app`, `assets`); the Store one is an MSIX
(`scripts/package-msix.ts`), the one Avi shares directly is a per-user install
that updates itself: no MSIX, no certificate, no administrator rights

|                             | Store                              | Standalone                                             |
| --------------------------- | ---------------------------------- | ------------------------------------------------------ |
| Installed by                | the Microsoft Store                | `cyber-journeys-setup.exe`, run by the user            |
| Where                       | the package under WindowsApps      | `%LOCALAPPDATA%\Cyber Journeys`                        |
| Layout                      | one package                        | `app-x.y.z` folders beside a root `cyber-journeys.exe` |
| Updates                     | the Store                          | the app itself, from the update feed                   |
| Startup entry               | the startup task, owned by Windows | the `Run` value, written by the app                    |
| Host entry in Edge          | the execution alias                | the root launcher                                      |
| Add or remove programs      | the Store's                        | its own entry, written by the app                      |
| Licence marker `isLicensed` | Store build only                   | never, a free build                                    |
| Uninstall                   | Settings, Apps                     | Settings, Apps, or `cyber-journeys.exe uninstall`      |

What differs follows the variant (`variant.json` beside the launcher) and
whether the payload carries a feed address (`updateFeedUrl` in `identity.json`)

The native messaging host name `com.avi12.cyber_journeys` is shared, so with
both installed the last `install` wins; `status` prints the manifest, the
registered path and the running host, which says which one Edge would spawn

# Layout

```text
%LOCALAPPDATA%\Cyber Journeys\
  cyber-journeys.exe     the root launcher: starts the newest app-x.y.z
  app-0.0.1\             a full payload (launcher, runtime, dist-app, assets)
  app-0.0.2\
  host\                  Edge's native messaging manifest
  companion.log
```

- The root launcher is the same program as the one in every folder; with no
  `runtime\node.exe` beside it, the Rust crate `winui-svelte-launcher` takes
  over: `Launcher::forward` starts the newest runnable `app-x.y.z` folder with
  the same arguments (a `.staging` or bad-marked folder is never chosen),
  `dispatch` runs a lifecycle switch, and `apply` swaps versions
- The crate sets `WINUI_SVELTE_APP_DIR` and `WINUI_SVELTE_INSTALL_ROOT` on every
  child; the app finds the root launcher from the second
- Edge's host entry, the `Run` value, the Start menu shortcut and the
  Add or remove programs entry all point at the root launcher, so an update never
  rewrites them; the app asks for it through `launcherPath`, which answers with
  the root launcher whenever it runs from an `app-x.y.z` folder

# Updates

One scheduler checks (`src/tray/tray.ts`): two minutes after the tray starts,
then every six hours, it asks the Store variant's installed version, or, for a
build with a feed, `Runtime.requestUpdateCheck()` of
`winui-svelte/chrome/runtime`

- The runtime downloads the newest zip of `releases.json`, checks its size and
  SHA-256, unpacks it into `app-x.y.z.staging` and renames it into place
- `onUpdateAvailable` makes the tray log it, call `Runtime.reload()`, which starts
  the root launcher with `--apply <pid>` (the `launcher` of the update source), and quit; the launcher waits for the old tray to end, starts the
  newest version with `WINUI_SVELTE_RESTARTED=1` and, when that version does
  not start, marks its folder bad and starts the one before it
- Staging holds a lock file, so the tray and the launcher never download or apply
  at once; an interrupted download resumes with a Range request
- The launcher runs `--updated <version>` in the new version and `--obsolete` in
  the old one; the app answers `--updated` by refreshing the program entry, so
  Add or remove programs shows the new version
- On start the tray prunes old folders (the running and the newest stay)

# Install and uninstall

- The setup exe (`cyber-journeys-setup.exe`, or `cyber-journeys-<version>.exe`
  for one version) downloads `releases.json`, verifies the zip, unpacks it into
  `app-x.y.z`, copies the launcher to the root, then runs
  `cyber-journeys.exe install` and `start`; it needs no administrator rights
- `install` (the word, or the launcher's `--install` switch) connects Edge and,
  for a build with a feed, calls `install` of `winui-svelte/updater`: the Add or
  remove programs entry (Uninstall runs the root launcher with `--uninstall`)
  and a Start menu shortcut
- `uninstall` (the word, or `--uninstall`, which `handleLifecycle` answers) first removes Edge's registration, the manifest and the `Run`
  value, then calls `uninstall` of `winui-svelte/updater`: the entry and the
  shortcut go, and a detached command deletes the install root a few seconds
  later
- A build with no feed (a dev run, the sandbox tests) writes no program entry
  and never updates itself

# Building

`bun run package:standalone --base-url=<where the folder is hosted>` writes to
`.output/companion-winui/standalone`

- `cyber-journeys-<version>.zip` and `releases.json`, made by `createRelease`
  of `winui-svelte/updater`
- `cyber-journeys-<version>.exe` and `cyber-journeys-setup.exe`, the setup
  exes, each with `<base-url>/releases.json` compiled in

The version is the one in `companion/package.json`; the app reads the feed
address from `identity.json`, which the build writes into every payload; the
feed is a Cloud Storage bucket served by a Cloud Run service, one region and
no CDN (`standalone-updates.md`)

# Real-machine checklist

- [ ] the script installs with no prompt and the app appears in Settings, Apps
- [ ] the Start menu shortcut starts the tray
- [ ] `cyber-journeys.exe status` shows a manifest whose path is the root launcher
- [ ] a higher version published to the feed is unpacked within six hours, the
      tray restarts into it, and Edge's entry and the shortcut are unchanged
- [ ] Settings, Apps, Uninstall removes the entry, the shortcut, the `Run` value,
      Edge's key and, after a few seconds, the folder
- [ ] both variants installed side by side: the last `install` wins and `status`
      shows it

# What the tests prove

- `test/unit/standalone-self-update.test.ts`: the variant and feed in the
  identity, the source an update reads, the root launcher standing for a version
  folder's, a version folder not being the Store hand-over copy
- `test/unit/standalone-program-entry.test.ts`: the program entry is written and
  removed only for a build with a feed
- `test/unit/tray-start.test.ts`: one scheduler serves both variants, and an
  unpacked update reloads and quits
- `test/unit/standalone-unpackaged.test.ts`: a run outside any package writes the
  `Run` value `"<launcher>" tray`, has no hand-over, and a moved folder is
  re-registered
- `test/integration/standalone-launcher.test.ts`: the payload installed into a
  sandbox as `app-x.y.z` with a root launcher: `install`, the host answering a
  framed `version` through the root launcher with clean stdout, `uninstall`; the
  registry goes to a throwaway subtree
