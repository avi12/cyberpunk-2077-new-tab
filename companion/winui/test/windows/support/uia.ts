import { execFileSync } from "node:child_process";
import path from "node:path";

const UIA_SCRIPT = path.join(import.meta.dirname, "uia.ps1");
const BYTE_ORDER_MARK = /^\uFEFF/u;

interface UiaAction {
  pid: number | undefined;
  action: "exists" | "names" | "invoke" | "select";
  id?: string;
}

/** Runs one of the PowerShell scripts here on the window of `pid`, and answers what it wrote */
export function runWindowScript({
  script,
  pid,
  action,
  args = []
}: {
  script: string;
  pid: number | undefined;
  action: string;
  args?: string[];
}) {
  return execFileSync(
    "powershell.exe",
    [
      "-NoProfile",
      "-ExecutionPolicy",
      "Bypass",
      "-File",
      script,
      "-ProcessId",
      String(pid),
      "-Action",
      action,
      ...args
    ],
    {
      encoding: "utf8",
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"]
    }
  ).trim();
}

export function uia({ pid, action, id = "" }: UiaAction) {
  const output = runWindowScript({
    script: UIA_SCRIPT,
    pid,
    action,
    args: ["-Id", id]
  });
  return output.length === 0 ? null : JSON.parse(output.replace(BYTE_ORDER_MARK, ""));
}
