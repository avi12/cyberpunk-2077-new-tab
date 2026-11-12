# Cyber Journeys: standalone updates

The standalone build updates itself from an unlisted address served by Cloud
Run; a tag push builds the release and uploads it to a Cloud Storage bucket

## How it works

```text
git tag vX.Y.Z  ->  GitHub Actions (windows-latest)
                      build the payload, then createRelease (output in .output/companion-winui/standalone)
                      sign in to Google with a short-lived token, no key file
                      deploy.ps1: check, upload (zips first, releases.json last), verify
                    -> gs://cyberpunk-2077-new-tab-journeys-updates/<token>/journeys/
                    <- Cloud Run service cyber-journeys-updates (me-west1) mounts the bucket
                       https://<service>.run.app/<token>/journeys/
                         releases.json                  never cached
                         cyber-journeys-<version>.zip   cached for a year, its name has the version
                         Install-CyberJourneys.ps1
```

- The tray asks `releases.json` two minutes after it starts and every six
  hours: a higher version is downloaded (resumed with HTTP Range when it
  stops), checked against the size and SHA-256 in the feed, unpacked next to the
  running one and started (see `standalone.md`)
- The service is a tiny static server with no dependencies
  (`infra/gcp/server`): it serves files of the bucket under
  `/<token>/journeys/` only and answers 404 to every other path, with no
  listing and no fallback page; `/health` answers 200
- The bucket is mounted into the service as a volume, so a release is an
  upload and needs no redeploy; the service is deployed once, by `setup.ps1`
- The feed address comes from one repository variable, `UPDATE_SERVICE_URL`:
  the workflow joins it with the token and the app into the base URL that the
  build embeds in `identity.json` as `updateFeedUrl` and that `deploy.ps1`
  checks against
- The project (`cyberpunk-2077-new-tab`) already existed (it serves the
  extension); `setup.ps1` never touches what is there, only the named bucket,
  service, service accounts and pool, and every `gcloud` call names the account
  explicitly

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

1. Run `gcloud auth login` as `avi6106@gmail.com` (the script names that
   account on every call and never uses the active one), run
   `pwsh winui/infra/gcp/setup.ps1 -WhatIf`, read the commands, then run it
   without `-WhatIf`; it creates only what is missing: the bucket, the two
   service accounts, the Workload Identity pool and provider, and, with a new
   token, the Cloud Run service (one `gcloud run deploy --source`, a few
   minutes); a re-run with no `-Token` leaves an existing service as it is, and
   `-Token <32 hex>` deploys it again with that token
2. In the repository (Settings, Secrets and variables, Actions) set the
   variables the script prints: `GCP_PROJECT_ID`,
   `GCP_WORKLOAD_IDENTITY_PROVIDER`, `GCP_SERVICE_ACCOUNT`, `UPDATE_BUCKET`,
   `UPDATE_SERVICE_URL` and `UPDATE_TOKEN`; there are no secrets, the release
   is not signed
3. Push the first tag, then walk the real-machine checklist

The service address is read again with
`gcloud run services describe cyber-journeys-updates --project cyberpunk-2077-new-tab --region me-west1 --format "value(status.url)" --account avi6106@gmail.com`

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
- After the upload: `releases.json` does not answer 200 as JSON, its newest
  version or the zip's size differs from what was uploaded, a Range request on
  the zip does not answer 206, or `/`, `/<token>/` or `/<token>/journeys/`
  answer anything but 404

## Security model

- The address is unlisted, not private: there is no index and no directory
  listing, every other path answers 404 and 128 random bits cannot be guessed,
  but anyone who has the link can download the release, and the link sits inside
  every installed copy; the service itself is open to the internet
  (`--allow-unauthenticated`), the token path is the only gate
- There is no signature: the integrity check is the SHA-256 in `releases.json`,
  served from the same place as the zip, so whoever can write to the bucket can
  push an update to every copy; the protection is who can write
- The bucket has uniform bucket-level access and no public access; the service
  reads it through its own service account (`roles/storage.objectViewer` on the
  bucket), and the publisher account `release-publisher` writes it
  (`roles/storage.objectAdmin` on the bucket only, no project role and no Cloud
  Run role, so a leaked token cannot touch the extension's resources or the
  service)
- GitHub reaches Google with a short-lived token (Workload Identity
  Federation), never a key file; Google accepts it only from this repository and
  only from a `v*` tag
- To rotate the token: pick a new one, run `setup.ps1 -Token <new>` (it deploys
  the service again and prints the values), set `UPDATE_TOKEN`, release, and
  send the new script; installed copies still look at the old address and stop
  updating until reinstalled; the old folder in the bucket can then be deleted
- `UPDATE_TOKEN` is a variable, so the workflow masks it by hand, and because
  the build output contains it (it is inside the payload and the script) the
  workflow uploads no artifacts

## Cost and limits

- Cloud Run serves from one region (`me-west1`) with no CDN in front: every
  download comes from there, so it is slower for a user far from it, and a
  cached edge copy exists only if a load balancer with Cloud CDN is added later
- The service scales to zero (minimum instances 0): the first request after a
  quiet period waits for a cold start; a check that fails is tried again at the next one
- Cloud Run, Cloud Storage and network egress are billed by use; confirm the
  current free tier and prices on the Google Cloud pricing pages
- Every update is a full download of the zip (the payload carries Node, so a few
  tens of megabytes); there are no delta packages, and the bucket keeps every
  zip ever uploaded until it is deleted by hand

## Rollback

Re-uploading an older tag restores the feed for new installs: run the workflow
from that tag with "Re-deploy a version that is not newer" ticked
It does not roll back machines that already updated, because the updater never
installs a lower version; for those, release a new, higher version containing
the fix

## Real-machine checklist

Only Avi can confirm these

- [ ] `setup.ps1` runs to the end and the service answers `/health`
- [ ] First release: the run is green, the feed serves `releases.json`, and `/`
      and `/<token>/` answer 404 in a browser
- [ ] A new `releases.json` is live within the verify step's wait (the bucket
      volume may cache a listing for a short while)
- [ ] `Install-CyberJourneys.ps1` installs on a clean PC without a prompt
- [ ] First end-to-end update: install version N, publish N+1, restart the tray
      and wait for the first check: the tray restarts into N+1 and Settings,
      Apps shows N+1
- [ ] Uninstall from Settings, Apps leaves nothing: no entry, no shortcut, no
      `Run` value, no Edge key, no folder
- [ ] Token rotation: the new token works, the new script installs, the old
      link answers 404
- [ ] Rollback: re-uploading the previous tag with the box ticked works
