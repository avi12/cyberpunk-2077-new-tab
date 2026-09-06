# Cyberpunk Journeys companion

A small standalone Windows app that hands Edge's **local** Copilot Journeys and Copilot tips to the
[Cyberpunk 2077 New Tab](../README.md) extension. It ships through the Microsoft Store as a paid
add-on; see [PACKAGING.md](PACKAGING.md).

Edge generates journey cards on the device and caches the tips catalogue it was served, filing both
under the browser profile as plaintext JSON. An extension cannot read a profile file, so this app
bridges that one gap over Chromium's
[native messaging](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging)
protocol. No network, no account, no tokens: it reads a local file and answers one question.

The extension is complete without it. With the app absent the new tab shows one line saying so and
nothing else about the page changes - which is what makes this an add-on rather than a dependency.
A tab left open on that line fills itself in a few seconds after the app is installed: nothing has to
be reloaded or restarted.

## Requirements

- **Edge on Windows.** Edge's Linux build has no journeys generator, and the macOS build is not one
  this app is built or tested against.
- **Nothing else.** The app is one native executable, compiled ahead of time: no runtime to install
  and none carried. SQLite comes from `winsqlite3.dll`, which is already in System32.
- **The .NET 10 SDK and the MSVC build tools** to build it, which a reader never needs.

## Use

```sh
cyberpunk-journeys             # be the app: hold presence and put an icon in the tray
cyberpunk-journeys install     # connect it to Edge
cyberpunk-journeys status      # what Edge would find right now, and which build it would spawn
cyberpunk-journeys start       # start it, so Edge is answered again
cyberpunk-journeys stop        # ask it to quit, which switches the feature off
cyberpunk-journeys read        # print the journeys it would hand over, as JSON
cyberpunk-journeys read-tips   # print the Copilot tips it would hand over, as JSON
cyberpunk-journeys uninstall   # disconnect it again
```

From a clone of the extension repo, `pnpm journeys` builds it, connects it and starts it in one go -
that is the whole setup. `pnpm journeys:status`, `pnpm journeys:stop` and `pnpm journeys:uninstall`
are the rest, and each of them builds first, so what answers is what you last wrote.

`install` writes a host manifest into `%LOCALAPPDATA%\Cyberpunk Journeys` and points
`HKCU\Software\Microsoft\Edge\NativeMessagingHosts\com.avi12.cyberpunk_journeys` at it. It does not go
next to the app: packaged for the Store the app's own directory is read-only, Edge is not allowed to
read it, and its name changes with every update.

The manifest names the executable itself, with no launcher script in between - Edge spawns a host with
the calling extension's origin as its first argument, and the app reads that as "be a host". Packaged,
it names the app execution alias the Store package publishes instead, because the payload lives where
Edge may not read - see [PACKAGING.md](PACKAGING.md). The app works out which it is from where it is
running, so nothing has to be told.

Only the extension named in `extension-identity.json` may talk to it. That id is permanent because
the extension declares its public key in its manifest, so the two never have to be re-paired.
`install --extension-id <id>` additionally allows a development build, which is loaded from a
different key and therefore has a different id.

`status` assumes none of that and reads it all back: the registry pointer, the manifest it names,
and then the host itself - it spawns the registered launcher the way Edge would and asks it its
version. So it prints two numbers, this folder's build and the one Edge would actually get. They are
the same until the Store installs and updates the app behind a checkout, and then they are not. A
host that cannot be reached says why in place of its version, and is waited on for five seconds at
the most.

## What it reads

A request names which of the two it wants, and the answer comes back filed under that same name. A
request naming nothing is asking for journeys, which for a while was all there was to ask for.

```
%LOCALAPPDATA%\Microsoft\Edge\User Data\<profile>\EdgeJourneys\EdgeJourneys.db
%LOCALAPPDATA%\Microsoft\Edge\User Data\<profile>\Copilot Tips\CopilotTipsCache.json
```

In the journeys database, table `journeys_data` holds one timestamped snapshot per row, and the
newest row is the live card set. Edge keeps that database open with a live write-ahead log, so the
app copies the file set to a temp directory and reads the copy - a snapshot read that never contends
with Edge's writer.

The tips file needs none of that. Where a journey is generated for one person out of their own
browsing, the tips are one catalogue Microsoft ships to everybody, which Edge fetches and writes
there verbatim - so that read is a `JSON.parse` of about 60 KB. The whole catalogue is handed over;
which three of it a new tab shows is the extension's decision.

With no profile named either read picks the most recently written file, since an extension cannot
tell which Edge profile it is running under.

## Layout

| File | Role |
| ---- | ---- |
| `dotnet/src/Program.cs` | The front door: which of the words it was given, and what that runs |
| `dotnet/src/Host.cs` | The native messaging endpoint Edge spawns - one request in, one answer out |
| `dotnet/src/NativeMessage.cs` | The wire: the framing, and the names that may be asked for |
| `dotnet/src/Journeys.cs` | The journeys database read, the only heavy work here |
| `dotnet/src/Sqlite.cs` | Windows' own SQLite, reached by P/Invoke, so no library is carried |
| `dotnet/src/Tips.cs` | The tips cache read |
| `dotnet/src/Install.cs` | Registration, unregistration, and reading back what Edge would find |
| `dotnet/src/Tray.cs` | The resident app and its right-click menu, drawn straight on Win32 |
| `dotnet/src/Interop.cs` | The Win32 surface the tray and the message boxes are made of |
| `dotnet/src/Presence.cs` | The pipe that says the app is running, and takes a stop |
| `dotnet/src/RegisteredHost.cs` | Spawning the registered host the way Edge does, to ask which build it is |
| `dotnet/src/Startup.cs` | The "Start with Windows" entry, written and read back |
| `dotnet/src/EdgePaths.cs` | Where Edge keeps its profiles, and the key it reads host manifests from |
| `dotnet/src/Identity.cs` | Host name, where the app writes, and the extension it serves |
| `packaging/` | The MSIX build - `pnpm journeys:package`, see [PACKAGING.md](PACKAGING.md) |
