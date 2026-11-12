# The standalone variant

Cyber Journeys ships as two MSIX packages built from one payload (the launcher, `runtime\node.exe`, `dist-app`, `assets`) by `scripts/package-msix.ts`; the Store one is `pnpm` `package:msix`-style (no flag), the one Avi shares directly is `pnpm package:standalone`

| | Store | Standalone |
|---|---|---|
| Package name | `avi12.CyberpunkJourneys` | `avi12.CyberpunkJourneys.Standalone` |
| Display name | Cyber Journeys | Cyber Journeys (standalone) |
| Publisher | the Store's own | `CN=avi12`, a self-signed certificate |
| Installed by | the Microsoft Store | `Install-CyberJourneys.ps1`, or the `.appinstaller` |
| Execution aliases | `cyber-journeys-tray.exe`, `cyber-journeys-host.exe` | `cyber-journeys-standalone-tray.exe`, `cyber-journeys-standalone-host.exe` |
| Startup entry | the startup task `CyberJourneysApp`, owned by Windows | the same |
| Updates | the Store | App Installer, every 12 hours on launch |
| Hand-over | packaged: the tray runs from `app\<version>` outside the package | the same |
| Licence marker `isLicensed` | Store build only | never, a free build |
| Files | package under WindowsApps; log and host manifest under `%LOCALAPPDATA%\Cyber Journeys` | the same |
| Uninstall | Settings, Apps | the same; `uninstall` disconnects Edge first |

Both run packaged, so what differs follows the variant (`variant.json` beside the launcher), not the package: the alias the app hands over to and writes into the host manifest, and nothing else

The native messaging host name `com.avi12.cyber_journeys` is shared, so with both installed the last `install` wins; `status` prints the manifest, the registered path and the running host, which says which one Edge would spawn

# Building

`pnpm package:standalone [--base-url=<where the files are hosted>]` writes to `.output/companion-winui/standalone`

- `avi12.CyberpunkJourneys.Standalone_<version>_x64.msix`, signed
- `avi12.CyberpunkJourneys.Standalone.cer`, the public certificate
- `Install-CyberJourneys.ps1`
- `cyber-journeys.appinstaller` with the update check set to 12 hours; `--base-url` defaults to the latest GitHub release downloads

The certificate with the subject `CN=avi12` is created once in `Cert:\CurrentUser\My` and reused, so an update keeps the publisher; the build never registers the package and never trusts the certificate on the machine that builds

# Sharing

1. Upload the four files to a GitHub release (the `.appinstaller` must be reachable at the `--base-url` it was built with)
2. Either send the `.msix`, the `.cer` and `Install-CyberJourneys.ps1`; the user runs the script in an administrator PowerShell and types yes
3. Or send the `.appinstaller` link; after the certificate is trusted once, opening it installs and later updates by itself (`Add-AppxPackage -AppInstallerFile <url>` does the same from a shell)
4. The user then runs `cyber-journeys-standalone-tray.exe install` and `start`

Windows trusts the package only because the certificate is in Trusted People, so the script asks for administrator rights and for a yes before it touches the machine; the package depends on the Windows App Runtime (`Microsoft.WindowsAppRuntime.2`), which must be installed first

# Real-machine checklist

- [ ] the script trusts the certificate and the package installs
- [ ] `cyber-journeys-standalone-tray.exe install` writes a manifest whose path is the standalone host alias
- [ ] a newer `.msix` published at the `.appinstaller` address updates within 12 hours of a launch, and the tray hands over to the new copy
- [ ] both variants installed side by side: the last `install` wins and `status` shows it
- [ ] `status` of the standalone build says licence "not checked - free build"

# What the tests prove

- `test/unit/package-manifest.test.ts`: the identity, the distinct aliases and that everything else equals the Store manifest
- `test/unit/standalone-variant.test.ts`: the alias follows the variant, packaged install writes it, an update hands over through it
- `test/unit/standalone-unpackaged.test.ts`: a run outside any package (a dev folder) writes the `Run` value `"<launcher>" tray`, has no hand-over and no update timer, and a moved folder is re-registered by `install` and by the tray's start
- `test/integration/standalone-launcher.test.ts`: the staged standalone payload in a sandbox: `install`, the host answering a framed `version` through the real launcher with clean stdout, `uninstall`; the manifest path is the launcher; the CLI runs through `runtime\node.exe` because the launcher gives a console-less child no pipe
