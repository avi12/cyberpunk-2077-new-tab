# The Steam build

`bun run package:steam --app-id=<id> --depot-id=<id>` stages `.output/companion-winui/steam`; `--stage-only` needs no ids

- `content/` is the depot: the shared payload, `variant.json` naming `steam`, `redist/` with the pinned Windows App Runtime installer, and `installscript.vdf`
- The app runs unpackaged from a copy in `%LOCALAPPDATA%\\Cyber Journeys\\app\\<version>`, so nothing resident holds the library folder open and Steam can update it; it never updates itself

## Hooks

All run as the signed-in user

| When                              | What runs                     | What it does                                                             |
| --------------------------------- | ----------------------------- | ------------------------------------------------------------------------ |
| Install                           | the runtime installer, once   | installs the Windows App Runtime                                         |
| Install and each update           | `--install`, once per version | copies the build out and points Edge at the copy                         |
| Start from Steam or at login      | `tray` from the library       | the same, then replaces an older running tray with the copy              |
| Library updated while a tray runs | the tray's periodic check     | starts the library launcher, which hands over                            |
| Uninstall                         | `--uninstall`                 | stops the tray, disconnects Edge, removes the login entry and the copies |

- No Steam DRM wrapper and no licence check, since Edge and the Windows login start the app without Steam

# Not done

- Whether Steam reruns a renamed install script entry after an update, and whether it shows the app as running while the copy's tray lives
- A copy Edge's host holds open survives uninstall
- No install has been tried through Steam: the install script keys follow Valve's documentation and are unverified
- Which install wins when the Store app is also present is undecided: they share one Edge registry key
