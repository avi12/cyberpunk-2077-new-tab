# Shipping the companion through the Microsoft Store

The app is sold up front, so the Store is the paywall: there is no licence check in the code and
none should be added. Owning the app *is* having it installed, and having it installed is the whole
of the entitlement.

## Building it

```bash
pnpm journeys:package             # stage the payload and pack it into an .msix
pnpm journeys:package --sign      # ...and sign it with a self-signed certificate
pnpm journeys:package --register  # ...or register the staged files in place, unsigned
```

Everything lands in `.output/companion/`. `companion/packaging/build.mjs` is the whole build:
it stages, generates `AppxManifest.xml` and the tile images, and calls the Windows SDK's `makeappx`
and `signtool` (it finds the newest SDK under `C:\Program Files (x86)\Windows Kits\10\bin`).

`--register` is the one to develop against. It needs Developer Mode rather than a signature, and it
installs the exact layout that goes into the package, so the manifest, the capabilities, the app
execution alias and the virtualization exclusions all behave as they will once packed.

Nothing in the package is checked in. `AppxManifest.xml` is generated because every value in it
already lives somewhere else - the version and description in `companion/package.json`, the Store
identity in `packaging/store-identity.json`, and the executable's own name in that same
`package.json`. The two registry keys and the data folder it must not virtualize are spelled out in
`packaging/manifest.mjs` and named beside the C# that writes them, because a manifest built by Node
cannot import a constant out of a C# file - that copy has to agree, and says so. The tile images are
rendered from `scripts/cyberpunk-logo.ico`, the same file the extension's icons come from.

## The shape of the package

An MSIX built from a Win32 payload (Desktop Bridge), and the payload is one file:
`cyberpunk-journeys.exe`, plus the generated manifest and `assets/`. The app is compiled ahead of
time to native code, so there is no runtime in the package and nothing beside the executable to keep
in step with it.

### One executable, three entry points

MSIX wants a real PE as an entry point and now has one. Each `Application` is that same executable
with a word after it saying which job it is doing, carried in `uap10:Parameters`:

| Application | Runs | Why |
| ----------- | ---- | --- |
| `App` | `tray` | what a person launches, and what the Start menu lists: the icon in the tray *is* the app running |
| `Reconnect` | `install` | the `windows.startupTask`, which repoints Edge after an update moves the payload |
| `Host` | nothing at all | what Edge spawns, reached through the `cyberpunk-journeys-host.exe` alias |

`Host` is given no parameter because it needs none: Edge spawns a native messaging host with the
calling extension's origin as its first argument, and the app reads an argument starting
`chrome-extension://` as "be a host". Nothing at all means the tray, which is what a windowed app
double-clicked from Explorer should do.

Nothing tells `install` that it is packaged, either. The app is running from
`C:\Program Files\WindowsApps` or it is not, and that is the whole question - so it answers it itself
rather than being handed a flag that can disagree with where it actually is.

### Why Edge is pointed at an app execution alias

The payload sits under `C:\Program Files\WindowsApps`, which Edge is not allowed to read, so the
native messaging manifest cannot name anything in there. The package publishes an alias for the
`Host` application instead, and Windows puts it in `%LOCALAPPDATA%\Microsoft\WindowsApps`, on `PATH`
and readable.

An alias launch **drops `uap10:Parameters`** - measured, not assumed. That costs this app nothing
where it used to cost it a launcher script: `Host` has no parameters to lose, and the tray alias is
only ever launched by the "Start with Windows" entry, which writes the word into the command line
itself. It is also why nothing at all has to mean the tray rather than something that needs saying.

## Updates, and why nothing waits for them

Windows cannot replace a file a process has open, and this app sits in the tray all day. Left alone,
that means every Store update stages and then waits for a sign-out.

So a package entry point does not stay running. It is a launcher: it copies itself to
`%LOCALAPPDATA%\Cyberpunk Journeys\app\<version>\`, starts that copy, and exits - about thirty
milliseconds, after which nothing under `WindowsApps` is held open by anything and the Store may swap
the package whenever it likes. The copy is what holds the tray. This is the shape Squirrel gives an
Electron app, arrived at for the same reason.

Two questions that look alike and are not, and the code keeps them apart:

| Question | Means | Decides |
| -------- | ----- | ------- |
| `Runtime.IsInsidePackage` | this process was started out of `WindowsApps` | whether to be a launcher or the app |
| `Install.IsPackaged` | this build belongs to a package, copy included | whether to point Edge at the alias or at a path |

Conflating them is a loop: a copy that reads itself as a launcher hands over to itself, and so does
the copy it starts.

### Picking the new build up without a sign-out

A browser checks its extensions for updates every few hours, swaps them silently, and tells nobody.
The tray does the same: every six hours it asks the registered host - which is the package's own
alias - what version it is. A different answer means the package has been updated underneath it, so
it starts the alias, and the launcher inside it stops this tray and starts the new copy. The icon
goes and comes back.

`windows.updateTask` would be the sanctioned hook for this, but it is a UWP background task and needs
a WinRT component: a second binary and the whole projection stack, inside an app whose point is being
one file that needs nothing. Six hours of polling costs one short-lived process.

## The two writes, and why they are the whole problem

Edge discovers the host through `HKCU\Software\Microsoft\Edge\NativeMessagingHosts\
com.avi12.cyberpunk_journeys`, which must point at a manifest Edge can read. `install` writes both
into `%LOCALAPPDATA%\Cyberpunk Journeys`.

A packaged app's `HKCU` and `%LOCALAPPDATA%` writes are **virtualized** by default: they land in the
package's private copies - `LocalCache\Local\...` and `SystemAppData\Helium\User.dat` - where Edge,
running outside the container, cannot see them. The install reports success either way.

**The `unvirtualizedResources` capability alone does not fix this.** It only permits the exemption;
what performs it is a pair of elements in `<Properties>`, naming the one folder and the one key that
must land for real:

```xml
<virtualization:FileSystemWriteVirtualization>
  <virtualization:ExcludedDirectories>
    <virtualization:ExcludedDirectory>$(KnownFolder:LocalAppData)\Cyberpunk Journeys</virtualization:ExcludedDirectory>
  </virtualization:ExcludedDirectories>
</virtualization:FileSystemWriteVirtualization>
<virtualization:RegistryWriteVirtualization>
  <virtualization:ExcludedKeys>
    <virtualization:ExcludedKey>HKCU\Software\Microsoft\Edge\NativeMessagingHosts\com.avi12.cyberpunk_journeys</virtualization:ExcludedKey>
  </virtualization:ExcludedKeys>
</virtualization:RegistryWriteVirtualization>
```

Everything else about the app stays virtualized. There is also a `desktop6` form that switches
virtualization off wholesale; it is not used, and it is a worse thing to ask a Store reviewer for.

The namespaces are deliberately **not** in `IgnorableNamespaces`: an OS that does not understand
these elements must refuse the package rather than install one that quietly writes nowhere.

Verify after any packaging change, on a machine where the app was installed from the package:

```powershell
reg query "HKCU\Software\Microsoft\Edge\NativeMessagingHosts\com.avi12.cyberpunk_journeys" /ve
```

The value must be a path that exists and that Edge can read. The private copies must stay empty:

```powershell
Get-ChildItem "$env:LOCALAPPDATA\Packages\avi12.CyberpunkJourneys_*\LocalCache\Local"
```

`cyberpunk-journeys status` asks the same question from the other end. It spawns whichever launcher
is registered and prints the version that host reports beside the one in this checkout, so a
registration left behind by an older build shows up as two different numbers rather than as nothing
at all.

## Capabilities

| Element | Why |
| ------- | --- |
| `<rescap:Capability Name="runFullTrust"/>` | a Desktop Bridge app needs it to run a real process |
| `<rescap:Capability Name="unvirtualizedResources"/>` | permits the two exclusions above |

Both are restricted and are approved as part of Store submission; state the reason as native
messaging registration for a browser extension, and that the exemption is scoped to one registry key
and one folder.

## Signing

`--sign` mints a self-signed certificate for the `Publisher` in `store-identity.json`, reuses it on
later builds, and signs with it. Windows will not install the result until that certificate is
trusted on the machine, which takes an elevated prompt once. Partner Center re-signs the upload with
the real publisher identity, so `Publisher` has to match the one Partner Center assigns before the
first submission.

## What does not change

The extension is unaffected by any of this. It asks for `nativeMessaging` as an optional permission,
talks to one host name, and shows a short "companion offline" line when it gets no answer - which is
also what a user who has not bought the app sees.
