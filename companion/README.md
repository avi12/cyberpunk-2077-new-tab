# Cyberpunk Journeys companion

A small standalone Windows app that hands Edge's **local** Copilot Journeys to the
[Cyberpunk 2077 New Tab](../README.md) extension. It ships through the Microsoft Store as a paid
add-on; see [PACKAGING.md](PACKAGING.md).

Edge generates journey cards on the device and files them under the browser profile as plaintext
JSON. An extension cannot read a profile file, so this app bridges that one gap over Chromium's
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
cyberpunk-journeys status      # what Edge would find right now, read back from the registry
cyberpunk-journeys read        # print the journeys it would hand over, as JSON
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

## What it reads

```
%LOCALAPPDATA%\Microsoft\Edge\User Data\<profile>\EdgeJourneys\EdgeJourneys.db
```

Table `journeys_data` holds one timestamped snapshot per row, and the newest row is the live card
set. Edge keeps the database open with a live write-ahead log, so the app copies the file set to a
temp directory and reads the copy - a snapshot read that never contends with Edge's writer. With no
profile named it picks the most recently written one, since an extension cannot tell which Edge
profile it is running under.

## Layout

| File | Role |
| ---- | ---- |
| `src/cli.mjs` | The app: `install`, `uninstall`, `status`, `read` |
| `src/host.mjs` | The native messaging endpoint Edge spawns - one request in, one answer out |
| `src/journeys.mjs` | The database read, the only real work here |
| `src/install.mjs` | Registration, unregistration, and reading back what Edge would find |
| `src/bootstrap.mjs` | How Node is told to run a script, wherever the app is installed |
| `src/edge-paths.mjs` | Where Edge keeps its profiles, and the key it reads host manifests from |
| `src/identity.mjs` | Host name, where the app writes, and the extension it serves |
| `extension-identity.json` | The extension's permanent id, generated from its keypair |
| `packaging/` | The MSIX build - `pnpm journeys:package`, see [PACKAGING.md](PACKAGING.md) |
