# Parity report: C# companion against the Node port

The report of the last run of the parity script, which was removed with `companion/dotnet`; it stays as the record

Run with `node --disable-warning=ExperimentalWarning scripts/parity/run.ts`; it builds two identical sandboxes (copies of Avi's real `Default` Journeys database and tips cache, a second profile `Profile 1` with a newer mtime, a `Local State` with `profile.info_cache`), points `LOCALAPPDATA` at each, runs both implementations on the same inputs and diffs stdout bytes, exit code, stderr and the new lines of `Cyber Journeys\companion.log` (timestamp stripped)

Result: 21 cases, 21 PASS (after the fix below; before it, `read` and `read-tips` were DIFF)

| Case                                                                                | Result                                                         |
| ----------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| status                                                                              | PASS (normalised: sandbox path, line ending)                   |
| read                                                                                | PASS after fix                                                 |
| read-tips                                                                           | PASS after fix                                                 |
| unknown command (text, exit 1)                                                      | PASS (normalised: line ending)                                 |
| host version, journeys, tips                                                        | PASS, bytes and member order identical                         |
| host journeys / tips with `Profile 1`                                               | PASS                                                           |
| host profile that does not exist                                                    | PASS (both fall back to the newest profile)                    |
| host unknown kind, empty body, malformed body, non-string kind, non-object body     | PASS                                                           |
| host length over the limit, negative length, truncated frame, truncated header, EOF | PASS (the default `journeys` answer, same as the C#)           |
| host watch handshake                                                                | PASS (first answer identical, process exits when stdin closes) |
| companion.log lines of every case                                                   | PASS, same text                                                |

## DIFFs found

| Id  | Finding                                                                                                                                                                                   | Class                                                                                                                                                                                                                                                               |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | `read` and `read-tips` printed a leading `"version"` member in the port; the C# prints the answer without it (`Payload.ToIndentedJson`, `Program.Print`)                                  | Bug in the port, fixed                                                                                                                                                                                                                                              |
| D2  | Redirected output: the C# ends lines with CRLF (`Console.WriteLine` on a stream writer), the port with LF                                                                                 | Quirk of the C#; its own comment in `Program.Print` says "a bare newline", so the port's LF is the stated intent; normalised in the script                                                                                                                          |
| D3  | The port decides "console or message box" by `isTTY`, so `node main.ts status > file` pops a message box; the C# attaches to the parent console and honours a redirect                    | To decide: a port launched with redirected output behaves differently from the C#; fix would be to treat a redirected stdout as a console (`hasConsole` in `src/setup/report.ts`) while a launch with no console at all (the packaged launcher) still gets the box  |
| D4  | Delivery without a console: the C# `status`, `read` and the other CLI commands show a message box when the process has no console (a WinExe); the port does the same through `showNotice` | Difference in how output is delivered, not in its text; same design on both sides. The harness runs the C# exe through a hidden PowerShell `Start-Process` with redirected streams and the port with a TTY shim (`scripts/parity/tty-shim.ts`) so no box ever shows |

## Fix made

- `src/core/payload.ts`: `Answer.toJson` accepts `version: null` to leave the member out
- `src/cli/read.ts`: `read` and `read-tips` ask for `toJson({ version: null })`; the host and watch answers keep the version first

The related unit tests (69) pass

## Not covered

- The app was running (a tray owns the presence pipe), so the `journeys`, `tips` and `watch` answers are the running-app answers; the "not running" answers were not compared
- `status` shows `connected: no` in the sandbox because no manifest exists under the sandbox `LOCALAPPDATA`; the registry is the real one, read only
- `tsc` reports one unrelated error in `test/integration/tray-menu.test.ts` (line 73), not touched
