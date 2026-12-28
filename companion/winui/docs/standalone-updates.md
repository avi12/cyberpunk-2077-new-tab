# Cyber Journeys: standalone updates

The standalone build updates itself from GitHub: a tag push builds the app and uploads it to one fixed
release of this repository, `companion-feed`, which every installed copy asks for a newer version

## How it works

```text
git tag companion-vX.Y.Z  ->  GitHub Actions (.github/workflows/companion-release.yml)
                      build the payload, the zip, the feed and the setup exes
                      upload them to the companion-feed release, releases.json last
                    <- github.com/avi12/cyberpunk-2077-new-tab/releases/download/companion-feed/
                         releases.json                  every version, with its size and SHA-256
                         cyber-journeys-<version>.zip   what an update downloads
                         cyber-journeys-<version>.exe   setup pinned to that version
                         cyber-journeys-setup.exe       setup of the newest version
```

- The tray asks `releases.json` two minutes after it starts and every six hours: a higher version is
  downloaded (resumed with HTTP Range when it stops), checked against the size and SHA-256 in the feed,
  unpacked next to the running one and started (see `standalone.md`)
- One fixed release rather than GitHub's `releases/latest`: that address belongs to whichever release is
  newest in the repository, which is usually the extension's
- The address is compiled into the setup exes and written to `identity.json` as `updateFeedUrl`; its one
  home is `scripts/release-standalone.ts`. Never rename or delete the `companion-feed` release or its tag:
  installed copies would stop finding updates
- The Store build ignores all of this, the Store updates it
- GitHub counts the downloads of every file; replacing `cyber-journeys-setup.exe` starts its count again,
  the files with a version in their name keep theirs

## What a user does once

Download `cyber-journeys-setup.exe` from the release and run it: no administrator rights; it is unsigned,
so SmartScreen warns on first run. From then on the app updates itself; Settings, Apps removes it

## The setup exe

`cyber-journeys-setup` (`src-tauri/setup`) only names the app; the work is `winui-svelte-setup`. It reads
`releases.json`, downloads the zip into the install root, checks its SHA-256, unpacks it into
`app-x.y.z`, copies the launcher to the root, runs `cyber-journeys.exe install`, then starts the tray.
`--root <folder>` installs elsewhere

## Cutting a release

1. Bump the version in `companion/package.json`; it must be higher than the live one, since the updater
   never installs a lower or equal version
2. Commit, then `git tag companion-vX.Y.Z` (exactly that version; a plain `v` tag is the extension's) and
   `git push origin companion-vX.Y.Z`

There is nothing to set up: no variables, no secrets, no server

## Trying an update without publishing

`bun run package:standalone --base-url=http://localhost:<port>` builds a release that looks for updates
on a local server of `.output/companion-winui/standalone`

## Security model

- There is no signature: the integrity check is the SHA-256 in `releases.json`, which sits beside the zip,
  so whoever can write releases to this repository can push an update to every copy
- The workflow writes with the short-lived token GitHub gives the run, only from a pushed `companion-v*` tag

## Rollback

Release a new, higher version containing the fix: a machine that already updated never goes back

## Real-machine checklist

- [ ] First release: the run is green and `releases.json` opens from the address above
- [ ] The repository's latest release is still the extension's
- [ ] `cyber-journeys-setup.exe` installs on a clean PC (past SmartScreen) and the tray starts
- [ ] Install version N, publish N+1, restart the tray: it restarts into N+1 and Settings, Apps shows N+1
- [ ] Uninstall from Settings, Apps leaves nothing: no entry, no shortcut, no `Run` value, no Edge key, no
      folder
