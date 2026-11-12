# Cyber Journeys: standalone updates

The standalone build updates itself from an unlisted address on Firebase
Hosting; a tag push builds the release and publishes it

## How it works

```text
git tag vX.Y.Z  ->  GitHub Actions (windows-latest)
                      build the payload, then createRelease (output in .output/companion-winui/standalone)
                      sign in to Google with a short-lived token, no key file
                      deploy.ps1: check, stage, firebase deploy, verify
                    -> https://cyber-journeys-updates.web.app/<token>/journeys/
                         releases.json                  never cached
                         cyber-journeys-<version>.zip   cached for a year, its name has the version
                         Install-CyberJourneys.ps1
```

- The tray asks `releases.json` two minutes after it starts and every six
  hours: a higher version is downloaded, checked against the size and SHA-256 in
  the feed, unpacked next to the running one and started (see `standalone.md`)
- This app has its own Google Cloud project (`cyberpunk-2077-new-tab`), Hosting
  site (`cyber-journeys-updates`), service account, Workload Identity pool and
  token; a Hosting deploy replaces the whole site, which is safe because nothing
  else lives in it
- The `infra/gcp` files are the same in both apps; only the defaults at the top
  of `setup.ps1` differ
- The project already existed (it serves the extension); `setup.ps1` never
  touches what is there, and only creates a Hosting site that is missing

## What a user does once

1. Get `Install-CyberJourneys.ps1` from the feed, or from Avi
2. Run it in PowerShell: no administrator rights, no certificate

From then on the app updates itself; Settings, Apps removes it

## Cutting a release

1. Bump the version in `package.json` of the companion (the repository root)
2. Commit, then `git tag vX.Y.Z` (`v` plus exactly that version) and
   `git push origin vX.Y.Z`
3. Watch the run; its last step says the version is live

The version must be higher than the live one: the updater never installs a
lower or equal version

## One-time setup, in order

1. Sign in with `gcloud auth login` and `firebase login` as an account that may
   create projects and IAM resources, run
   `pwsh winui/infra/gcp/setup.ps1 -WhatIf`, read the commands, then run it
   without `-WhatIf` (pass `-Token <32 hex>` on a re-run to keep the token); it
   creates only what is missing and prints the values for the next step
2. In the repository (Settings, Secrets and variables, Actions) set the
   variables `GCP_PROJECT_ID`, `GCP_WORKLOAD_IDENTITY_PROVIDER`,
   `GCP_SERVICE_ACCOUNT`, `UPDATE_SITE` and `UPDATE_TOKEN`; there are no
   secrets, the release is not signed
3. Push the first tag, then walk the real-machine checklist

## Checks that stop a bad release

The workflow and `deploy.ps1` refuse to publish when any of these fail

- The tag is not `v` plus the `package.json` version, or the run is not from a
  tag
- The install script does not name this feed's `releases.json` (a build made
  without a base URL)
- A release listed has no zip, or the zip's size or SHA-256 differs from the
  feed
- The live newest version is not lower than this one (`allow_older` to
  re-deploy)
- After the deploy: `releases.json` does not answer 200 as JSON, its newest
  version or the zip's size differs from what was deployed, or `/`, `/<token>/`
  or `/<token>/journeys/` answer anything but 404

## Security model

- The address is unlisted, not private: there is no index and no directory
  listing, every other path answers 404 and 128 random bits cannot be guessed,
  but anyone who has the link can download the release, and the link sits inside
  every installed copy
- There is no signature: the integrity check is the SHA-256 in `releases.json`,
  served from the same place as the zip, so whoever can write to the feed can
  push an update to every copy; the protection is who can deploy
- GitHub reaches Google with a short-lived token (Workload Identity
  Federation), never a key file; Google accepts it only from this repository and
  only from a `v*` tag, and the service account holds Hosting and Service Usage
  roles only
- Those roles apply to the whole project, not to one site: the service account
  could also deploy to the extension's existing Hosting site; only the pool
  condition and the workflow's own site keep it away, so guard the repository
  and its tags accordingly
- To rotate the token: pick a new one (`setup.ps1 -Token <new>` prints the
  values again), set `UPDATE_TOKEN`, release, and send the new script;
  installed copies still look at the old address and stop updating until
  reinstalled
- `UPDATE_TOKEN` is a variable, so the workflow masks it by hand, and because
  the build output contains it (it is inside the payload and the script) the
  workflow uploads no artifacts

## Cost and limits

Firebase Hosting's free tier (Spark) has included about 10 GB of storage and
10 GB of transfer a month; confirm the current figures on the Firebase pricing
page
Every update is a full download of the zip (the payload carries Node, so a few
tens of megabytes); there are no delta packages, and the feed keeps only what
the last deploy held

## Rollback

Redeploying an older tag restores the feed for new installs: run the workflow
from that tag with "Re-deploy a version that is not newer" ticked
It does not roll back machines that already updated, because the updater never
installs a lower version; for those, release a new, higher version containing
the fix

## Real-machine checklist

Only Avi can confirm these

- [ ] First release: the run is green, the feed serves `releases.json`, and `/`
      and `/<token>/` answer 404 in a browser
- [ ] `Install-CyberJourneys.ps1` installs on a clean PC without a prompt
- [ ] First end-to-end update: install version N, publish N+1, restart the tray
      and wait for the first check: the tray restarts into N+1 and Settings,
      Apps shows N+1
- [ ] Uninstall from Settings, Apps leaves nothing: no entry, no shortcut, no
      `Run` value, no Edge key, no folder
- [ ] Token rotation: the new token deploys, the new script installs, the old
      link answers 404
- [ ] Rollback: re-deploying the previous tag with the box ticked works
