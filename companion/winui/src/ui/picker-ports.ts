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
  NOTICE: "single-profile-notice",
  LIST: "profile-list",
  AUTOMATIC: "profile-automatic",
  AUTHOR: "author-link",
  VERSION: "version-text"
} as const;

export function profileAutomationId(directory: string) {
  return `profile-${directory}`;
}
