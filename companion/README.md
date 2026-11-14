# Cyber Journeys companion

A small standalone Windows app that hands Edge's **local** Copilot Journeys and Copilot tips to the
[Cyberpunk 2077 New Tab](../README.md) extension. It ships through the Microsoft Store as a paid
add-on - [the listing](https://apps.microsoft.com/detail/9PL9NRMWFT3R), and
[PACKAGING.md](PACKAGING.md) for how it gets there.

Edge generates journey cards on the device and caches the tips catalogue it was served, filing both
under the browser profile as plaintext JSON. An extension cannot read a profile file, so this app
bridges that one gap over Chromium's
[native messaging](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging)
protocol. No network, no account, no tokens: it reads a local file and answers one question.

The extension is complete without it. With the app absent the new tab shows one line saying so and
nothing else about the page changes - which is what makes this an add-on rather than a dependency.
A tab left open on that line fills itself in a few seconds after the app is installed: nothing has to
be reloaded or restarted.

## Where this lives

This repository is the closed half of a pair. It is checked out as `companion/` inside
[cyberpunk-2077-new-tab](https://github.com/avi12/cyberpunk-2077-new-tab), which is open source under
GPL-3 and is where the extension lives. On disk the two are one tree; in git they are two
repositories, and only this one is private.

The build depends on that arrangement in one place: `winui/` reads `extension-identity.json` from
the directory above this repository, because the extension owns its own identity and both sides need
it. Built anywhere else, that path finds nothing.

See [LICENSE](LICENSE). The extension is separately licensed and the two are separate programs -
they exchange one JSON object over stdio and neither is linked into the other.

## Requirements

- **Edge on Windows.** Edge's Linux build has no journeys generator, and the macOS build is not one
  this app is built or tested against.
- **Nothing else.** The Store package carries its own pinned Node, and Windows App Runtime comes as a
  declared dependency the Store installs. SQLite is Node's own `node:sqlite`.
- **Node, pnpm and the Rust toolchain** to build it, which a reader never needs: the launcher is a
  small Rust program, the app is TypeScript on [winui-svelte](https://github.com/avi12/winui-svelte).

## Use

```sh
cyber-journeys             # be the app: hold presence and put an icon in the tray
cyber-journeys install     # connect it to Edge
cyber-journeys status      # what Edge would find right now, and which build it would spawn
cyber-journeys start       # start it, so Edge is answered again
cyber-journeys stop        # ask it to quit, which switches the feature off
cyber-journeys read        # print the journeys it would hand over, as JSON
cyber-journeys read-tips   # print the Copilot tips it would hand over, as JSON
cyber-journeys uninstall   # disconnect it again
```

Installed from the Store none of that is typed. Launching the app is the setup: the tray connects
itself to Edge the first time it starts, says so in a balloon, and says so too if it could not. Every
login after that Windows starts it again, and it finds itself already connected.

From a clone of the extension repo, `pnpm journeys` builds it, connects it and starts it in one go -
that is the whole setup. `pnpm journeys:status`, `pnpm journeys:stop` and `pnpm journeys:uninstall`
are the rest, and each of them builds first, so what answers is what you last wrote.

`install` writes a host manifest into `%LOCALAPPDATA%\Cyber Journeys\host` and points
`HKCU\Software\Microsoft\Edge\NativeMessagingHosts\com.avi12.cyber_journeys` at it. It does not go
next to the app: packaged for the Store the app's own directory is read-only, Edge is not allowed to
read it, and its name changes with every update.

The manifest names the executable itself, with no launcher script in between - Edge spawns a host with
the calling extension's origin as its first argument, and the app reads that as "be a host". Packaged,
it names the app execution alias the Store package publishes instead, because the payload lives where
Edge may not read - see [PACKAGING.md](PACKAGING.md). The app works out which it is from where it is
running, so nothing has to be told.

Only the extension named in `extension-identity.json` may talk to it. That id is permanent because
the extension declares its public key in its manifest - the Chrome Web Store's own key for the item,
so a build from the repository and a download from the store are one id and the two never have to be
re-paired. `install --extension-id <id>` additionally allows a build loaded from some other key.

`status` assumes none of that and reads it all back: the registry pointer, the manifest it names,
and then the host itself - it spawns the registered launcher the way Edge would and asks it its
version. So it prints two numbers, this folder's build and the one Edge would actually get. They are
the same until the Store installs and updates the app behind a checkout, and then they are not. A
host that cannot be reached says why in place of its version, and is waited on for five seconds at
the most.

## Where it runs from

Windows cannot replace a file a process has open, so an app that sits in the tray all day from its
install directory is an app whose updates wait for it to be closed. Packaged, what the Store installs
is therefore a launcher: it copies itself to `%LOCALAPPDATA%\Cyber Journeys\app\<version>\`,
starts the copy and exits - about thirty milliseconds, after which nothing in `WindowsApps` is held
open and the package may be swapped whenever the Store likes.

The resident copy asks the registered host its version every six hours, which is the same question
`status` prints. An answer that is not its own means the package has been updated behind it, so it
starts the package's launcher and lets that stop it and take over: an update lands without anyone
closing anything. Older copies are deleted on the way through, and one still in use refuses to be,
which the next handover finds gone.

Unpackaged none of that runs: the build you just made is the one that runs, from where you built it -
and "Start with Windows" in the tray menu is a `Run` key this app writes. Packaged it is not offered
as a switch, because the package declares a startup task that Windows switches on and off in its own
settings; the menu opens that rather than writing a second entry it could never turn off.

## What it reads

A request names which of the two it wants, and the answer comes back filed under that same name. A
request naming nothing is asking for journeys, which for a while was all there was to ask for.

```
%LOCALAPPDATA%\Microsoft\Edge\User Data\<profile>\EdgeJourneys\EdgeJourneys.db
%LOCALAPPDATA%\Microsoft\Edge\User Data\<profile>\Copilot Tips\CopilotTipsCache.json
```

In the journeys database, table `journeys_data` holds one timestamped snapshot per row, and the
newest row is the live card set. Edge's own file is opened read-only first, which is what a
write-ahead log is for: a reader and the writer working at the same time, costing nothing. Only when
that is refused - a database held under an exclusive lock, or a closed browser that left no
shared-memory index to attach to - is the file set copied to a temp directory and the copy read
instead. The copy is worth avoiding: measured here it is 52 MB, and about two thirds of what
answering Edge costs.

The tips file needs none of that. Where a journey is generated for one person out of their own
browsing, the tips are one catalogue Microsoft ships to everybody, which Edge fetches and writes
there verbatim - so that read is a `JSON.parse` of about 60 KB. The whole catalogue is handed over;
which three of it a new tab shows is the extension's decision.

With no profile named either read picks the most recently written file, since an extension cannot
tell which Edge profile it is running under.

## If security software gets in the way

Worth saying plainly, because the app's shape invites the question: it reads a browser profile, it
copies a database, and packaged it runs from a copy of itself. Those are three of the things an
infostealer does, and heuristics do not read intent.

What the app does **not** do is the rest of that shape. It opens no socket - there is no HTTP stack,
no TLS and no DNS resolver in it, so there is nowhere for anything to be sent. The only code it loads
is its own: the pinned Node and the bundle published beside it, from its own directory,
running only that bundle, with no `eval`, no download step and no plugin path. It writes to exactly one folder
and one registry key, both named in the package manifest.

Everything it writes lives in one place:

```
%LOCALAPPDATA%\Cyber Journeys
```

That folder holds the log, the copy the app runs from when it is installed from the Store,
`snapshot\`, where a database copy goes when the live one will not open, and `host\`, which holds
the one file Edge reads. Nothing is written anywhere else, and nothing is left in `%TEMP%`.

Only `host\` is exempt from the package's write virtualization, because only that one has to be
readable from outside the container. The rest is written inside it and goes with the package, which
is the whole of the app's answer to what an uninstall leaves behind.

A read that is blocked now says so rather than answering with an empty list - `read` refuses with the
reason it was given, the same sentence reaches the new tab, and both are in the log. "No journeys
yet" and "something stopped me reading them" stopped looking alike.

Shipped from the Store the app is signed by Microsoft, which is most of this problem solved: the
signature travels with the copy, since it lives in the executable rather than beside it. A build you
made yourself is signed by nobody, and that is the one your own machine is most likely to complain
about.

## Layout

The app is `winui/`, a Node app on winui-svelte; its own contributor rules are in
[winui/CLAUDE.md](winui/CLAUDE.md)

| Path | Role |
| ---- | ---- |
| `winui/src/main.ts` | The front door: which of the words it was given, and what that runs |
| `winui/src/cli/` | The command line: `install`, `uninstall`, `status`, `start`, `stop`, `run`, `read`, `read-tips` |
| `winui/src/core/` | The feature: the native messaging host and its wire, the journeys and tips read, the presence pipe, the profiles and the choice, the watch, the log |
| `winui/src/setup/` | How the app gets onto the machine: registration, the host manifest, the registered host, startup, the hand-over, self-update |
| `winui/src/tray/` | The resident tray and its menu |
| `winui/src/ui/`, `winui/src/window/` | The profile picker, a Svelte window in a process of its own |
| `winui/src-tauri/launcher/` | The Rust launcher that is the package's executable: it starts Node with the same arguments |
| `winui/package/` | The `AppxManifest.xml` the package is built from |
| `winui/scripts/` | The build, the MSIX, the standalone release and `parity/run.ts` |
| `winui/docs/` | The packaging notes, the standalone variant, the parity plan, report and matrix |
| `packaging/` | What the extension checkout calls: `pnpm journeys` and `pnpm journeys:package`, see [PACKAGING.md](PACKAGING.md) |
| `dotnet/` | The C# build this app replaced, kept as the fallback until the real-machine checklist in [winui/docs/packaging.md](winui/docs/packaging.md) is ticked; the parity matrix is `winui/docs/parity-matrix.md` |
