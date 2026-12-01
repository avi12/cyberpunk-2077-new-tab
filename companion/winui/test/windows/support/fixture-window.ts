import { appendFileSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { workerData } from "node:worker_threads";

import { auditAccessibility } from "winui-svelte/accessibility/audit";

import { runPickerWindow } from "#src/window/picker-window.ts";

const POLL_MILLISECONDS = 100;
const FIXTURE_DIRECTORY = process.env["PICKER_FIXTURE_DIR"] ?? "";
const STATE_FILE = path.join(FIXTURE_DIRECTORY, "state.json");
const AUDIT_FILE = path.join(FIXTURE_DIRECTORY, "audit.json");
const WRITES_FILE = path.join(FIXTURE_DIRECTORY, "writes.log");

interface State {
  profiles: {
    directory: string;
    name: string;
  }[];
  chosen: string;
}

function readState() {
  const state: State = JSON.parse(readFileSync(STATE_FILE, "utf8"));
  return state;
}

function record(line: string) {
  appendFileSync(WRITES_FILE, `${line}\n`);
}

function createPorts() {
  return {
    profiles: {
      list: () => readState().profiles,
      isChoosable: (list: readonly unknown[]) => list.length > 1,
      settle(list: readonly { directory: string }[]) {
        const { chosen } = readState();
        const isKnown = list.some(profile => profile.directory === chosen);
        return isKnown ? chosen : "";
      },
      write: (directory: string) => record(`write ${directory}`),
      clear: () => record("clear"),
      watch(onChanged: () => void) {
        let last = statSync(STATE_FILE).mtimeMs;
        const timer = setInterval(() => {
          const now = statSync(STATE_FILE).mtimeMs;
          const isChanged = now !== last;
          if (isChanged) {
            last = now;
            onChanged();
          }
        }, POLL_MILLISECONDS);
        return { close: () => clearInterval(timer) };
      }
    },
    log: {
      write: (message: string) => record(`log ${message}`)
    },
    shell: {
      open: (target: string) => record(`open ${target}`)
    },
    identity: {
      displayName: "Cyber Journeys",
      version: "9.9.9",
      authorUrl: "https://avi12.com"
    }
  };
}

await runPickerWindow({
  createPorts,
  iconPath: String(workerData.iconPath),
  audit(root: Parameters<typeof auditAccessibility>[0]) {
    const findings = auditAccessibility(root).map(({ ruleId, path, name, automationId, suggestion }) => ({
      ruleId,
      path,
      name,
      automationId,
      suggestion
    }));
    writeFileSync(AUDIT_FILE, JSON.stringify(findings));
  }
});
