# Packaging Cyber Journeys on winui-svelte

The MSIX of the Node app, built to behave like the C# package described in
`companion/PACKAGING.md`; nothing below has been run on a real machine yet,
see the checklist at the end

## Build

```bash
node scripts/package-msix.ts               # launcher, dist-app, stage, pack unsigned
node scripts/package-msix.ts --skip-build  # reuse the launcher and dist-app
node scripts/package-msix.ts --sign        # also sign with a self-signed certificate
node scripts/package-msix.ts --register    # register the stage in place (Developer Mode)
```

Everything lands in `.output/companion-winui/`; the unsigned `.msix` is what
Partner Center wants (it signs on upload); `--sign` and `--register` are
implemented and have not been run

| Step | What                                                                                                                                                                                                   |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1    | `cargo build --release` in `src-tauri/launcher` (static CRT, no dependencies)                                                                                                                          |
| 2    | `winui build` builds `dist-app` (not reimplemented here)                                                                                                                                               |
| 3    | `runtime\node.exe` from the pinned Node release, SHA-256 checked, cached in `%LOCALAPPDATA%\cyber-journeys\node-cache`, never taken from PATH                                                          |
| 4    | `assets\` is `winui/assets` plus the tile and Store images rendered by `companion/packaging/assets.mjs` from `scripts/cyberpunk-logo.ico`                                                              |
| 5    | `AppxManifest.xml` is `package/AppxManifest.xml` with identity, version and description filled in by `package/manifest.ts` from `companion/package.json` and `companion/packaging/store-identity.json` |
| 6    | `makeappx pack`                                                                                                                                                                                        |

To raise Node, change `NODE_VERSION` and `NODE_ZIP_SHA256` together (the hash is
the zip's line in `SHASUMS256.txt`)

## The shape of the package

```text
cyber-journeys.exe     the launcher; the one Application's executable and both aliases
runtime\node.exe       the pinned Node
dist-app\              the bundle (main.js is the entry)
assets\                tray menu icons, tile and Store images
AppxManifest.xml
```

This is also the install tree the hand-over copies to
`%LOCALAPPDATA%\Cyber Journeys\app\<version>` (`setup/runtime.ts`: the folder
holding the running executable is copied into a private folder under `snapshot\`,
then renamed into place, so two processes never fill the same folder)

One `Application` (`App`), as in the C# package: two aliases
(`cyber-journeys-tray.exe`, `cyber-journeys-host.exe`), the startup task
`CyberJourneysApp` (enabled), capabilities `runFullTrust` and
`unvirtualizedResources`, and the two virtualization exclusions (the folder
`%LOCALAPPDATA%\Cyber Journeys\host` and the Edge native messaging key)

## The launcher

`cyber-journeys.exe` finds `runtime\node.exe` and `dist-app\main.js` beside
itself and runs Node with the same arguments; the alias that started it decides
nothing, the arguments do

| Launch                                            | Decided by             | Node gets                                                                              |
| ------------------------------------------------- | ---------------------- | -------------------------------------------------------------------------------------- |
| no arguments                                      |                        | `tray`                                                                                 |
| first argument `chrome-extension://...` or `host` | Edge spawning the host | the arguments unchanged, and this process's stdin, stdout and stderr handles unchanged |
| anything else                                     |                        | the arguments unchanged                                                                |

It is a windows-subsystem exe and starts Node without a console window; it adds
no output of its own and forwards Node's exit code; a missing runtime shows a
message box; it sets `CYBER_JOURNEYS_APP_DIR` (the install tree) and
`CYBER_JOURNEYS_LAUNCHER` (its own path) for the app; the decision logic is in
`src-tauri/launcher/src/launch_mode.rs` with `cargo test`

Checked here against a stand-in `main.js`: a binary frame piped into an Edge
style launch came back byte for byte, exit code 7 was forwarded, and no
arguments produced `tray`

## Differences from the C# package

| C#                                                             | Node port                                                                                                                                                                                                                     |
| -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| self-contained .NET and the Windows App SDK inside the package | a pinned `node.exe` inside the package; the Windows App Runtime is a declared `PackageDependency` (`Microsoft.WindowsAppRuntime.2`, 2.2.0.0, copied from any-stt), installed by the Store, because the picker window loads it |
| the app is the executable                                      | a launcher is the executable and starts Node                                                                                                                                                                                  |
| `Runtime.IsInsidePackage` looks at the executable path         | the same check sees `node.exe`, so the app needs the launcher's path (see below)                                                                                                                                              |
| the self-contained publish                                     | the package packed to 40 MB with a stub bundle (the Node binary dominates)                                                                                                                                                    |

## Changes the other agents' files need

- `setup/context.ts` takes `executablePath` from `process.execPath`, which is
  `runtime\node.exe`; so `sourceDirectory` is the `runtime` folder, and the copy
  and the detached start of `copyPath` (`app\<version>\node.exe tray`) would run
  Node with `tray` as the script; they should use `CYBER_JOURNEYS_LAUNCHER` (the
  launcher's path) and `CYBER_JOURNEYS_APP_DIR` when set; the hand-over then
  copies the whole stage and starts `app\<version>\cyber-journeys.exe tray`
- the same variable is what the registered host manifest path and the alias
  checks should name, since `process.execPath` is never the launcher
- the picker process must be started through the launcher too, or by
  `process.execPath` with the script, so that it inherits the package identity

## Real-machine checklist

Only Avi's desktop can confirm these; none is claimed to work

- [ ] `--register` in Developer Mode, then the app starts from the Start menu and
      the tray appears
- [ ] registry virtualization from a packaged `node.exe`: after `install`,
      `reg query "HKCU\Software\Microsoft\Edge\NativeMessagingHosts\com.avi12.cyber_journeys" /ve`
      shows a real path, and `%LOCALAPPDATA%\Packages\avi12.CyberpunkJourneys_*\LocalCache\Local`
      stays empty (the exclusion is declared for the package, and the writing
      process is a child of the launcher, which should inherit it; unproven)
- [ ] Edge spawns `cyber-journeys-host.exe` through the alias with clean stdio:
      the extension gets a framed answer, no console window flashes, and an alias
      launch really reaches Node with `chrome-extension://...` as the first argument
- [ ] the startup task: enabled by default, shown in Task Manager startup apps,
      starts the tray at sign-in without a window
- [ ] the hand-over to `%LOCALAPPDATA%\Cyber Journeys\app\<version>`, the
      take-over after a package update, and that the copy does not keep a file
      under `WindowsApps` open (a bundled `node.exe` is a larger copy than the C# exe)
- [ ] the picker window opens from a packaged process (Windows App Runtime
      resolved through the dependency, with no bootstrap)
- [ ] the package installs on a clean machine that has never had the Windows App
      Runtime, from the Store, and from a sideload with a trusted certificate

Top Store certification risks

1. a bundled `node.exe` (a general purpose interpreter with a process spawn API)
   may be questioned under the policies on code that downloads or runs other code;
   the answer is that it runs only the package's own signed bundle
2. `runFullTrust` and `unvirtualizedResources` are restricted capabilities and
   need the same justification as the C# submission: native messaging
   registration for a browser extension, scoped to one key and one folder
3. the `PackageDependency` on the Windows App Runtime and the new package size;
   also the product name `Cyber Journeys` (the earlier 10.1.1.1 finding about
   "Journeys")
