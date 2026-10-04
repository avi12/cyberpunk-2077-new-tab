# Shipping the companion through the Microsoft Store

The listing is [Cyber Journeys](https://apps.microsoft.com/detail/9PL9NRMWFT3R). The
`9PL9NRMWFT3R` in that address is the product id Partner Center assigned when the submission was
created; it is permanent, and it answers 404 until a submission passes certification.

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

An MSIX built from a Win32 payload (Desktop Bridge). The payload is `cyber-journeys.exe` and the
framework it needs beside it, plus the generated manifest and `assets/`: the app is a WinUI 3 app
published self-contained, so the .NET runtime and the Windows App SDK are in the package rather than
being something a reader has to install before the app they bought will start.

It was one file before the profile picker, when the app was compiled ahead of time to native code.
WinUI 3 cannot be, and that trade is made deliberately - see the csproj, which carries the whole of
the reasoning.

### One executable, two entry points

MSIX wants a real PE as an entry point and now has one. Each `Application` is that same executable
with a word after it saying which job it is doing, carried in `uap10:Parameters`:

| Application | Runs | Why |
| ----------- | ---- | --- |
| `App` | `tray` | what a person launches, what the Start menu lists, and what Windows starts at login: the icon in the tray *is* the app running |
| `Host` | nothing at all | what Edge spawns, reached through the `cyber-journeys-host.exe` alias |

There used to be a third, `Reconnect`, running `install` as the `windows.startupTask`. It was wrong
twice over. It repointed Edge and then left nothing running, so every login ended with the app
connected and switched off - and `install` reports what it did, which with no console to attach to is
a **message box waiting on a click at every sign-in**. The startup task is on `App` now: the tray
registers itself when it starts, so one entry point does both jobs and neither of those happens.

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

An alias launch **drops `uap10:Parameters`** - measured, not assumed - and a startup task's handling
of them is documented nowhere. Neither costs this app anything, because nothing at all already means
the tray: `Host` has no parameters to lose, and all three ways `App` can start - the Start menu, the
tray alias, the startup task - arrive at the same job whether the word survives or not. That is the
whole reason the bare default is the tray rather than something that has to be said.

## From purchase to paired, with nothing asked of the reader

The Store is the paywall and the install is the entitlement, so the shortest honest path from paying
to seeing cards is: buy it, launch it once, done.

1. The Store installs the package. Nothing may auto-run at this point - MSIX does not allow it - so
   the app waits in the Start menu.
2. The reader launches it. `App` starts, which inside the package means the launcher: it copies
   itself out and hands over (below), and the copy is the tray.
3. The tray takes its icon, then calls `ConnectIfNeeded`. Edge has never heard of the app, so it
   writes the manifest and the registry pointer itself. **Nothing else is asked of the reader.**
4. It says so, once, in a balloon - and says so too when it could not, with the reason. That launch
   is the only moment somebody finds out whether what they paid for works, so a silent failure is
   not an option.
5. An open new tab fills itself in within a few seconds. Nothing is restarted.

Every login after that, the startup task starts the same tray, which finds itself already connected
and says nothing.

The one thing outside the app's reach is the extension's own `nativeMessaging` permission, which is
optional and is granted in the new tab. The extension already has a state for it - `permissionNeeded`
- and shows the prompt there.

## Updates, and why nothing waits for them

Windows cannot replace a file a process has open, and this app sits in the tray all day. Left alone,
that means every Store update stages and then waits for a sign-out.

So a package entry point does not stay running. It is a launcher: it copies itself to
`%LOCALAPPDATA%\Cyber Journeys\app\<version>\`, starts that copy, and exits - about thirty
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
a WinRT component and a second binary to host it - machinery for a question that is one short-lived
process every six hours.

## The two writes, and why they are the whole problem

Edge discovers the host through `HKCU\Software\Microsoft\Edge\NativeMessagingHosts\
com.avi12.cyber_journeys`, which must point at a manifest Edge can read. `install` writes the
manifest into `%LOCALAPPDATA%\Cyber Journeys\host`.

A packaged app's `HKCU` and `%LOCALAPPDATA%` writes are **virtualized** by default: they land in the
package's private copies - `LocalCache\Local\...` and `SystemAppData\Helium\User.dat` - where Edge,
running outside the container, cannot see them. The install reports success either way.

**The `unvirtualizedResources` capability alone does not fix this.** It only permits the exemption;
what performs it is a pair of elements in `<Properties>`, naming the one folder and the one key that
must land for real:

```xml
<virtualization:FileSystemWriteVirtualization>
  <virtualization:ExcludedDirectories>
    <virtualization:ExcludedDirectory>$(KnownFolder:LocalAppData)\Cyber Journeys\host</virtualization:ExcludedDirectory>
  </virtualization:ExcludedDirectories>
</virtualization:FileSystemWriteVirtualization>
<virtualization:RegistryWriteVirtualization>
  <virtualization:ExcludedKeys>
    <virtualization:ExcludedKey>HKCU\Software\Microsoft\Edge\NativeMessagingHosts\com.avi12.cyber_journeys</virtualization:ExcludedKey>
  </virtualization:ExcludedKeys>
</virtualization:RegistryWriteVirtualization>
```

Everything else about the app stays virtualized, and `host\` is a leaf of its own so that
"everything else" is as much as it can be. MSIX has no uninstall hook, and nothing written outside
the container is removed with the package - so what is left on a machine after an uninstall is
exactly what is excluded here: one manifest a few hundred bytes long, and one registry value that
points at it and no longer resolves. The log, the chosen profile and the database copy, which is
45 MB, stay inside the container and go when the package does.

There is also a `desktop6` form that switches virtualization off wholesale; it is not used, and it
is a worse thing to ask a Store reviewer for.

The namespaces are deliberately **not** in `IgnorableNamespaces`: an OS that does not understand
these elements must refuse the package rather than install one that quietly writes nowhere.

Verify after any packaging change, on a machine where the app was installed from the package:

```powershell
reg query "HKCU\Software\Microsoft\Edge\NativeMessagingHosts\com.avi12.cyber_journeys" /ve
```

The value must be a path that exists and that Edge can read. The private copies must stay empty:

```powershell
Get-ChildItem "$env:LOCALAPPDATA\Packages\avi12.CyberpunkJourneys_*\LocalCache\Local"
```

`cyber-journeys status` asks the same question from the other end. It spawns whichever launcher
is registered and prints the version that host reports beside the one in this checkout, so a
registration left behind by an older build shows up as two different numbers rather than as nothing
at all.

## Capabilities

| Element | Why |
| ------- | --- |
| `<rescap:Capability Name="runFullTrust"/>` | a Desktop Bridge app needs it to run a real process |
| `windows.startupTask` on `App` | the app is resident by design; `Enabled="true"` makes that the default, and Windows keeps the switch |
| `<rescap:Capability Name="unvirtualizedResources"/>` | permits the two exclusions above |

Both are restricted and are approved as part of Store submission; state the reason as native
messaging registration for a browser extension, and that the exemption is scoped to one registry key
and one folder.

## The identity and the name are not the same string

`store-identity.json` carries both, and they deliberately disagree:

| Field | Value | Who reads it |
| ----- | ----- | ------------ |
| `name` | `avi12.CyberpunkJourneys` | Windows, as `Identity Name` - and Partner Center, which refuses an upload whose identity is not a name reserved on the product |
| `displayName` | `Cyber Journeys` | everybody else: the Store listing, the Start menu, the tray, the tile |

The Store's 10.1.1.1 finding was about the **product name**, which is the display one. `Identity Name`
is not shown to anybody, it is already reserved on product `9PL9NRMWFT3R`, and changing it would mean
reserving another name and quite possibly a new product entry. So it stays, and the rename stopped at
the string a reader actually sees.

The first rename, to Cyber Journeys, took everything else with it - the executable, both aliases, the
native messaging host id, the folder under `%LOCALAPPDATA%`, the namespace. Certification then raised
10.1.1.1 again, on "Journeys", which is Edge's own feature name. The second rename, to Cyber Trails,
changed only `displayName`: nobody reads `cyber-journeys` but the machine, so the executable and
everything after it kept that name. That submission was then withdrawn and `displayName` put back to
Cyber Journeys, to try the name once more. `Identity Name` is the oldest of them all, and this table
is the reason it looks like an oversight and is not.

## Signing

`--sign` mints a self-signed certificate for the `Publisher` in `store-identity.json`, reuses it on
later builds, and signs with it. Windows will not install the result until that certificate is
trusted on the machine, which takes an elevated prompt once. Partner Center re-signs the upload with
the real publisher identity, so `Publisher` has to match the one Partner Center assigns before the
first submission.

That one is a GUID, not a name: `CN=D2BFC8D1-2861-4675-B017-532DF9D0F1D2`, read off the product's
**Product identity** page. It is also what decides the package family name - Windows hashes the
publisher string into the suffix - so `CN=avi12` produced `avi12.CyberpunkJourneys_1ntj27rhr9nj6`
where the Store wanted `avi12.CyberpunkJourneys_qtd86b9sxbcky`, and refused the upload twice over
for one wrong value.

## What does not change

The extension is unaffected by any of this. It asks for `nativeMessaging` as an optional permission,
talks to one host name, and shows a short "companion offline" line when it gets no answer - which is
also what a user who has not bought the app sees.
