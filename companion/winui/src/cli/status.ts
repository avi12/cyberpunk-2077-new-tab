import type { InstallState } from "#src/setup/install.ts";
import type { VersionAnswer } from "#src/setup/registered-host.ts";

import { COMMAND } from "./command.ts";
import type { CliIdentity, CliOutput } from "./environment.ts";

export interface StatusPort {
  readInstall(): InstallState;
  isRunning(): Promise<boolean>;
  askVersion(manifestPath: string): Promise<VersionAnswer>;
}

/** Both versions, side by side: the running host is asked rather than assumed, so a mismatch shows */
export async function runStatus({
  output,
  identity,
  status
}: {
  output: CliOutput;
  identity: CliIdentity;
  status: StatusPort;
}) {
  const state = status.readInstall();
  const isAppRunning = await status.isRunning();
  const answer = await status.askVersion(state.registeredManifestPath);
  const version = "version" in answer ? answer.version : "";
  const error = "error" in answer ? answer.error : "";
  const hasRegistered = state.registeredManifestPath.length > 0;
  const hasVersion = version.length > 0;

  output.line(`${identity.appName} ${identity.version}`);
  output.line(`  connected   : ${state.isInstalled ? "yes" : "no"} - ${state.describe()}`);
  output.line(`  app         : ${isAppRunning ? "running" : "not running"}`);
  output.line(`  manifest    : ${state.manifestPath}`);
  output.line(`  registered  : ${hasRegistered ? state.registeredManifestPath : "nothing"}`);
  output.line(`  host        : ${state.hostEntry}`);
  output.line(`  packaged    : ${state.isPackaged ? "yes" : "no"}`);
  output.line(`  extension id: ${state.extensionId}`);
  output.line(`  this build  : ${identity.version}`);
  output.line(`  licence     : ${identity.isStoreBuild ? "checked against the Store" : "not checked - free build"}`);
  output.line(`  running host: ${hasVersion ? version : `not reached - ${error}`}`);

  if (!state.isInstalled) {
    output.line(`run "${identity.appName} ${COMMAND.INSTALL}" to connect it`);
    return 0;
  }

  if (!isAppRunning) {
    output.line(`run "${identity.appName} ${COMMAND.START}" to start it - Edge is told no until then`);
  }

  const isVersionMismatch = hasVersion && version !== identity.version;
  if (isVersionMismatch) {
    output.line(`heads up: Edge would spawn ${version}, not the ${identity.version} in this folder`);
  }

  return 0;
}
