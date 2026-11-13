import type { LogPort, ProfilesPort, ShellPort, TrayIdentity } from "#src/tray/ports.ts";

export interface PickerPorts {
  profiles: ProfilesPort;
  log: Pick<LogPort, "write">;
  shell: Pick<ShellPort, "open">;
  identity: Pick<TrayIdentity, "displayName" | "version" | "authorUrl">;
  focusRequests?: {
    subscribe(onRequest: () => void): () => void;
  };
}

export const AUTOMATION_IDS = {
  notice: "single-profile-notice",
  list: "profile-list",
  automatic: "profile-automatic",
  author: "author-link",
  version: "version-text"
} as const;

export function profileAutomationId(directory: string) {
  return `profile-${directory}`;
}
