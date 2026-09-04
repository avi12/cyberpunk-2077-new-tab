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
identity in `packaging/store-identity.json`, the registry key and data folder in `src/`, and the
Node bootstrap in `src/bootstrap.mjs`. The tile images are rendered from
`scripts/cyberpunk-logo.ico`, the same file the extension's icons come from.

## The shape of the package

An MSIX built from a Win32 payload (Desktop Bridge): `node.exe`, `src/`, `extension-identity.json`,
`package.json`, `README.md`, and the generated manifest and `assets/`.

### There is no launcher executable

MSIX wants a real PE as an entry point and this app is JavaScript, so each entry point *is*
`node.exe`, told which script to run through `uap10:Parameters`.

A parameter cannot name the script by absolute path - the install directory carries the package's
full version and moves with every update - and a relative path would resolve against whatever
working directory the caller happened to have. So the parameters carry the snippet in
`src/bootstrap.mjs`, which finds the script next to the running executable. `process.execPath` is the
real path inside the package even when the process was started through an app execution alias, which
is what makes this work.

Three entry points, one job each, so none of them has to read an argument to know what it is:

| Application | Runs | Why |
| ----------- | ---- | --- |
| `Connect` | `cli.mjs install --packaged --hold` | what a person launches; `--hold` keeps the console up long enough to be read |
| `Reconnect` | `cli.mjs install --packaged` | the `windows.startupTask`, which repoints Edge after an update moves the payload |
| `Host` | `host.mjs` | what Edge spawns, reached through the `cyberpunk-journeys-host.exe` alias |

`--packaged` is how `install` knows to point Edge at the alias instead of at a local `node.exe`. The
package manifest is the only thing that knows the app came from an `.msix`, so it says so outright
rather than leaving the installer to guess from a path.

### Why Edge is pointed at an app execution alias

The payload sits under `C:\Program Files\WindowsApps`, which Edge is not allowed to read, so the
native messaging manifest cannot name anything in there. The package publishes an alias for the
`Host` application instead, and Windows puts it in `%LOCALAPPDATA%\Microsoft\WindowsApps`, on `PATH`
and readable.

An alias launch **drops `uap10:Parameters`** - measured, not assumed: the process starts as a bare
`node.exe` reading its script from stdin, which is where Edge is writing native messages. It does
forward arguments given on its own command line. A native messaging manifest carries no arguments
either, so `install` writes a one-line `launch-host.bat` that supplies them, and points Edge at that.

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
