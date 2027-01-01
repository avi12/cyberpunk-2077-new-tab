import type { InstallState } from "#src/setup/install.ts";

import type { CliIdentity, CliOutput } from "./environment.ts";

const EXTENSION_ID_FLAG = "--extension-id";

interface InstallCommandPort {
  perform(extraExtensionIds: string[]): InstallState;
  remove(): Promise<void>;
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
  const extraExtensionIds = args.filter((_, iArgument) => args[iArgument - 1] === EXTENSION_ID_FLAG);
  const installed = install.perform(extraExtensionIds);
  output.line(`${identity.appName} ${identity.version} is connected to Edge`);
  output.line(`  manifest  : ${installed.manifestPath}`);
  output.line(`  host      : ${installed.hostEntry}`);
  output.line(`  packaged  : ${installed.isPackaged ? "yes" : "no"}`);
  output.line(`  extension : ${installed.extensionId}`);
  output.line("an open new tab picks it up within a few seconds - no restart");
  return 0;
}

export async function runUninstall({
  output,
  identity,
  install
}: {
  output: CliOutput;
  identity: CliIdentity;
  install: InstallCommandPort;
}) {
  await install.remove();
  output.line(`${identity.appName} is disconnected from Edge`);
  return 0;
}
