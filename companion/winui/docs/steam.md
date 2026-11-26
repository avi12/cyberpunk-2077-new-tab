# The Steam build

`pnpm package:steam --app-id=<id> --depot-id=<id>` stages `.output/companion-winui/steam`; `--stage-only` needs no ids

- `content/` is the depot: the shared payload, `variant.json` naming `steam`, `redist/` with the pinned Windows App Runtime installer, and `installscript.vdf`
- The install script installs the runtime and connects Edge once, and stops the tray and disconnects Edge before removal, all as the signed-in user
- The app runs unpackaged from the library folder: Edge and the login entry point at `cyber-journeys.exe` there, and it never updates itself
- No Steam DRM wrapper and no licence check, since Edge and the Windows login start the app without Steam

# Not done

- Updates while the tray or Edge's host runs: both hold `runtime\node.exe` open in the library folder, so Steam may fail to replace it
- No install has been tried through Steam: the install script keys follow Valve's documentation and are unverified
- Which install wins when the Store app is also present is undecided: they share one Edge registry key
