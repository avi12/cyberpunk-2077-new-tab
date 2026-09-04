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
- **Node.js >= 22.5** when running from source - the reader uses the built-in `node:sqlite`. The
  Store build carries its own Node.

## Use

```sh
cyberpunk-journeys install     # connect it to Edge
cyberpunk-journeys status      # what Edge would find right now, and which build it would spawn
cyberpunk-journeys read        # print the journeys it would hand over, as JSON
cyberpunk-journeys read-tips   # print the Copilot tips it would hand over, as JSON
cyberpunk-journeys uninstall   # disconnect it again
```

From a clone of the extension repo the same commands are `pnpm journeys:install`,
`pnpm journeys:status` and `pnpm journeys:uninstall`.

`install` writes a host manifest and a one-line launcher into `%LOCALAPPDATA%\Cyberpunk Journeys`, and
points `HKCU\Software\Microsoft\Edge\NativeMessagingHosts\com.avi12.cyberpunk_journeys` at the
manifest. Neither goes next to the app: packaged for the Store the app's own directory is read-only,
Edge is not allowed to read it, and its name changes with every update.

Run from source, the launcher has the running Node's absolute path baked in, so the app never depends
on whatever `PATH` Edge spawns it with. `install --packaged` instead points it at the app execution
alias the Store package publishes - see [PACKAGING.md](PACKAGING.md).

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
| `src/cli.mjs` | The app: `install`, `uninstall`, `status`, `read`, `read-tips` |
| `src/host.mjs` | The native messaging endpoint Edge spawns - one request in, one answer out |
| `src/native-message.mjs` | The wire: the framing, and the names that may be asked for |
| `src/journeys.mjs` | The journeys database read, the only heavy work here |
| `src/tips.mjs` | The tips cache read |
| `src/install.mjs` | Registration, unregistration, and reading back what Edge would find |
| `src/registered-host.mjs` | Spawning the registered host the way Edge does, to ask which build it is |
| `src/bootstrap.mjs` | How Node is told to run a script, wherever the app is installed |
| `src/edge-paths.mjs` | Where Edge keeps its profiles, and the key it reads host manifests from |
| `src/identity.mjs` | Host name, where the app writes, and the extension it serves |
| `extension-identity.json` | The extension's permanent id, generated from its keypair |
| `packaging/` | The MSIX build - `pnpm journeys:package`, see [PACKAGING.md](PACKAGING.md) |
