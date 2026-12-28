import type { InstallState } from "#src/setup/install.ts";

import type { CliIdentity, CliOutput } from "./environment.ts";

const EXTENSION_ID_FLAG = "--extension-id";

export interface InstallCommandPort {
  perform(extraExtensionIds: string[]): InstallState;
  remove(): void;
}

function extraExtensionIds(args: readonly string[]) {
  const ids: string[] = [];
  for (let i = 0; i < args.length - 1; i++) {
    const next = args[i + 1];
    const isFlagWithValue = args[i] === EXTENSION_ID_FLAG && next !== undefined;
    if (isFlagWithValue) {
      ids.push(next);
    }
  }

  return ids;
}

export function runInstall({
  args,
  output,
  identity,
  install
}: {
  args: readonly string[];
  output: CliOutput;
  identity: CliIdentity;
  install: InstallCommandPort;
}) {
  const installed = install.perform(extraExtensionIds(args));
  output.line(`${identity.appName} ${identity.version} is connected to Edge`);
  output.line(`  manifest  : ${installed.manifestPath}`);
  output.line(`  host      : ${installed.hostEntry}`);
  output.line(`  packaged  : ${installed.isPackaged ? "yes" : "no"}`);
  output.line(`  extension : ${installed.extensionId}`);
  output.line("an open new tab picks it up within a few seconds - no restart");
  return 0;
}

export function runUninstall({
  output,
  identity,
  install
}: {
  output: CliOutput;
  identity: CliIdentity;
  install: InstallCommandPort;
}) {
  install.remove();
  output.line(`${identity.appName} is disconnected from Edge`);
  return 0;
}
