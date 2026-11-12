# Cyber Journeys: standalone updates

The standalone MSIX updates itself through App Installer, from an unlisted
address on Firebase Hosting; a tag push builds, signs and publishes it

## How it works

```text
git tag vX.Y.Z  ->  GitHub Actions (windows-latest)
                      build and sign (output in .output/companion-winui/standalone, beside the repository)
                      sign in to Google with a short-lived token, no key file
                      deploy.ps1: check, stage, firebase deploy, verify
                    -> https://cyber-journeys-updates.web.app/<token>/journeys/
                         cyber-journeys.appinstaller   never cached
                         the msix          cached for a year, its name has the version
                         Cyber Journeys certificate (.cer), Install-CyberJourneys.ps1, latest.json
```

- The `.appinstaller` has `OnLaunch` with a 12 hour check: when the app starts
  and 12 hours have passed since the last check, Windows reads the
  appinstaller, sees a higher `Version`, downloads the msix and installs it
  when the app next closes
- This app has its own Google Cloud project (`cyberpunk-2077-new-tab`), Hosting site
  (`cyber-journeys-updates`), service account, Workload Identity pool, token and signing
  secrets; a Hosting deploy replaces the whole site, which is safe because
  nothing else lives in it
- The `infra/gcp` files are the same in both apps; only the defaults at the top
  of `setup.ps1` differ
- The project already existed (it serves the extension). `setup.ps1` never touches
  what is there: read-only checks on 2026-11-12 showed Firebase enabled, no
  billing account, no service accounts, no Workload Identity pools, and only the
  Resource Manager, Service Management, Service Usage and Home APIs on; the
  existing Hosting sites could not be listed (the Firebase CLI was not signed in
  for that account), so pick a `-Site` name that is unused (default
  `cyber-journeys-updates`); the script only creates a site that is missing

## What a user does once

1. Get `Install-CyberJourneys.ps1`, `Cyber Journeys certificate (.cer)` and the msix from the feed, or from Avi
2. Run `Install-CyberJourneys.ps1` in an administrator PowerShell and type `yes`: it trusts the
   certificate and installs the app
3. Or, once the certificate is trusted, install from the link:
   `Add-AppxPackage -AppInstallerFile https://cyber-journeys-updates.web.app/<token>/journeys/cyber-journeys.appinstaller`

From then on the app updates itself

## Cutting a release

1. Bump the version in `winui/package.json`
2. Commit, then `git tag vX.Y.Z` (`v` plus exactly that version) and
   `git push origin vX.Y.Z`
3. Watch the run; its last step says the version is live

The version must be higher than the live one: App Installer never installs a
lower or equal version

## One-time setup, in order

1. Create the signing certificate once (below) and keep the `.pfx` safe
2. Sign in with `gcloud auth login` and `firebase login` as an account that
   may create projects and IAM resources, run
   `pwsh winui/infra/gcp/setup.ps1 -WhatIf`, read the commands, then run it without
   `-WhatIf` (pass `-Token <32 hex>` on a re-run to keep the token); it
   creates only what is missing: nothing for the project itself, the Hosting site `cyber-journeys-updates`, the
   `release-publisher` service account and the GitHub trust, and prints the
   values for the next step
3. In each repository (Settings, Secrets and variables, Actions) set the
   variables `GCP_PROJECT_ID` (this app's own project), `GCP_WORKLOAD_IDENTITY_PROVIDER`,
   `GCP_SERVICE_ACCOUNT`, `UPDATE_SITE`, `UPDATE_TOKEN` and the secrets
   `STANDALONE_PFX_BASE64`, `STANDALONE_PFX_PASSWORD`
4. Push the first tag, then walk the real-machine checklist

### The signing certificate

The publisher `CN=avi12` is inside every installed copy; an update signed under
another publisher is refused by Windows, so mint the certificate once and reuse
it (ten years here); the other app may use the same one or its own

```powershell
$certificate = New-SelfSignedCertificate -Type Custom -Subject 'CN=avi12' `
  -FriendlyName 'avi12 standalone' -KeyUsage DigitalSignature `
  -KeyExportPolicy Exportable -NotAfter (Get-Date).AddYears(10) `
  -CertStoreLocation Cert:\CurrentUser\My `
  -TextExtension @('2.5.29.37={text}1.3.6.1.5.5.7.3.3', '2.5.29.19={text}')
$password = Read-Host -AsSecureString 'PFX password'
Export-PfxCertificate -Cert $certificate -FilePath avi12-standalone.pfx -Password $password
[Convert]::ToBase64String([IO.File]::ReadAllBytes('avi12-standalone.pfx')) | Set-Clipboard
```

Paste the clipboard into `STANDALONE_PFX_BASE64` and the password into
`STANDALONE_PFX_PASSWORD`, and keep the `.pfx` in a password manager: losing it
means every installed copy must be reinstalled

The local package script finds a certificate by subject in
`Cert:\CurrentUser\My`, so this one also signs local builds; a copy installed
from an older, locally minted certificate has another key, so trust the new
`.cer` and reinstall once

## Checks that stop a bad release

The workflow and `deploy.ps1` refuse to publish when any of these fail

- The tag is not `v` plus the `package.json` version, or the run is not from a
  tag
- The certificate subject is not `CN=avi12`, it has no private key or it
  expires within 30 days
- The msix manifest, the appinstaller and the `.cer` disagree on name, version
  or publisher, or the msix is not signed by that `.cer`
- The appinstaller URLs are not under this feed (a build without the base URL)
- The live appinstaller has another name or publisher (installed copies would
  stop updating), or a version not lower than this one
- After the deploy: the appinstaller does not answer 200 with
  `application/appinstaller`, its `MainPackage` `Uri` or `Version` differ from
  the msix just deployed, the msix size differs, or `/`, `/<token>/` or
  `/<token>/journeys/` answer anything but 404

## Security model

- The address is unlisted, not private: there is no index and no directory
  listing, every other path answers 404 and 128 random bits cannot be guessed,
  but anyone who has the link can download the package and the certificate, and
  the link sits inside every appinstaller
- To rotate: pick a new token (`setup.ps1 -Token <new>` prints the values
  again), set `UPDATE_TOKEN` in this repository, release, and send the new
  appinstaller link; the next deploy replaces the site, so the old address
  answers 404, and installed copies, which still look at the old address, stop
  updating until reinstalled from the new link
- The real protection is the signature: Windows installs an update only when
  it is signed under the publisher the app was installed with, so a stranger
  with the link cannot push a bad update; a leaked `.pfx` could
- Trusting the `.cer` lets that publisher install packages on that PC, so give
  it only to people who know Avi
- GitHub reaches Google with a short-lived token (Workload Identity
  Federation), never a key file; Google accepts it only from this repository
  and only from a `v*` tag, and the service account holds Hosting and Service
  Usage roles only
- Those roles apply to the whole project, not to one site: the service account could also deploy to the extension's existing Hosting site; only the pool condition and the workflow's own site keep it away, so guard the repository and its tags accordingly
- `UPDATE_TOKEN` is a variable, so the workflow masks it by hand, and because
  the build output contains it (it is inside the appinstaller) the workflow
  uploads no artifacts

## Cost and limits

Firebase Hosting's free tier (Spark) has included about 10 GB of storage and
10 GB of transfer a month; confirm the current figures on the Firebase pricing
page
At roughly 51 MB a package that is about 200 full downloads a month, and each
update is one download; a single Hosting file may be up to 2 GB, so the msix is
far inside the limit

## Rollback

Redeploying an older tag restores the feed for new installs: run the workflow
from that tag with "Re-deploy a version that is not newer" ticked
It does not roll back machines that already updated, because App Installer
never installs a lower version; for those, release a new, higher version
containing the fix

## Real-machine checklist

Only Avi can confirm these

- [ ] First release: the run is green, the feed serves the appinstaller, and
      `/` and `/<token>/` answer 404 in a browser
- [ ] Certificate trust: `Install-CyberJourneys.ps1` trusts the new `.cer` on a clean PC and
      the msix installs
- [ ] First end-to-end update: install version N from the feed, publish N+1,
      start the app and wait up to 12 hours: the version changes with no trust
      prompt
- [ ] App Installer's own page for the package shows the update when forced,
      and the update keeps the settings
- [ ] Token rotation: the new token deploys, the new link installs, the old
      link answers 404
- [ ] Rollback: re-deploying the previous tag with the box ticked works
- [ ] A build signed by another certificate is refused by the workflow, not by
      a user's PC
