/**
 * How `node.exe` is told to run one of this app's scripts.
 *
 * Packaged, the app's own directory is named after the package's full version and moves with every
 * update, so nothing may write that path down: not the package manifest's launch parameters, and not
 * the launcher Edge spawns. Both instead hand Node this snippet, which finds the script next to the
 * running executable - the one thing that is always true wherever the app is installed.
 *
 * The script is spliced into `process.argv` where a real script path would have been, so a script
 * reading its own arguments cannot tell the difference.
 */

/**
 * `quote` is what wraps the snippet in whatever the arguments are about to be embedded in - a plain
 * quote on a command line, an escaped one inside an XML attribute.
 */
export function nodeArguments({ script, args = [], quote = `"` }) {
  const code = [
    "import{dirname,join}from'node:path'",
    "import{pathToFileURL}from'node:url'",
    `process.argv.splice(1,0,join(dirname(process.execPath),'src','${script}'))`,
    "await import(pathToFileURL(process.argv[1]).href)"
  ].join(";");

  return ["--input-type=module", "-e", `${quote}${code}${quote}`, ...args].join(" ");
}
