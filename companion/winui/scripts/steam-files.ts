/** The text files Steam reads: the install script that ships in the depot, and the two SteamPipe build scripts */
import { LifecycleEvent } from "winui-svelte/updater";

import { LAUNCHER_FILE_NAME, REDIST_FOLDER } from "#src/core/variants.ts";

export const INSTALL_SCRIPT_FILE_NAME = "installscript.vdf";
export const RUNTIME_INSTALLER_PATH = `${REDIST_FOLDER}/WindowsAppRuntimeInstall-x64.exe`;
export const CONTENT_FOLDER = "content";
const BUILD_OUTPUT_FOLDER = "output";
const INDENT = "\t";

interface VdfBlock {
  [key: string]: string | VdfBlock;
}

function quote(text: string) {
  return `"${text.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;
}

function blockText({ block, depth }: { block: VdfBlock; depth: number }) {
  const indent = INDENT.repeat(depth);
  let text = "";
  for (const [key, value] of Object.entries(block)) {
    if (typeof value === "string") {
      text += `${indent}${quote(key)} ${quote(value)}\n`;
      continue;
    }

    const inner = blockText({
      block: value,
      depth: depth + 1
    });
    text += `${indent}${quote(key)}\n${indent}{\n${inner}${indent}}\n`;
  }

  return text;
}

function vdf(block: VdfBlock) {
  return blockText({
    block,
    depth: 0
  });
}

function installedFile(relativePath: string) {
  return `%INSTALLDIR%\\${relativePath.replaceAll("/", "\\")}`;
}

/**
 * What Steam runs around an install, all as the signed-in user since Edge's registration is per user: the Windows
 * App Runtime installer once, the install hook once per version (its entry name carries the version, so an update
 * runs it again), and the uninstall hook before the files are removed
 */
export function installScript({ appId, version }: { appId: string; version: string }) {
  const hasRunKey = `HKEY_LOCAL_MACHINE\\Software\\Valve\\Steam\\Apps\\${appId}`;
  const launcher = installedFile(LAUNCHER_FILE_NAME);
  return vdf({
    InstallScript: {
      "Run Process": {
        "Windows App Runtime": {
          HasRunKey: hasRunKey,
          "Process 1": installedFile(RUNTIME_INSTALLER_PATH),
          "Command 1": "--quiet",
          AsCurrentUser: "1"
        },
        [`Connect Edge ${version}`]: {
          HasRunKey: hasRunKey,
          "Process 1": launcher,
          "Command 1": `--${LifecycleEvent.INSTALL}`,
          AsCurrentUser: "1"
        }
      },
      "Run Process On Uninstall": {
        "Disconnect Edge": {
          "Process 1": launcher,
          "Command 1": `--${LifecycleEvent.UNINSTALL}`,
          AsCurrentUser: "1"
        }
      }
    }
  });
}

export function depotBuildFileName(depotId: string) {
  return `depot_build_${depotId}.vdf`;
}

export function appBuildScript({
  appId,
  depotId,
  description
}: {
  appId: string;
  depotId: string;
  description: string;
}) {
  return vdf({
    AppBuild: {
      AppID: appId,
      Desc: description,
      ContentRoot: CONTENT_FOLDER,
      BuildOutput: BUILD_OUTPUT_FOLDER,
      Depots: {
        [depotId]: depotBuildFileName(depotId)
      }
    }
  });
}

export function depotBuildScript({ depotId }: { depotId: string }) {
  return vdf({
    DepotBuild: {
      DepotID: depotId,
      FileMapping: {
        LocalPath: "*",
        DepotPath: ".",
        Recursive: "1"
      },
      InstallScript: INSTALL_SCRIPT_FILE_NAME
    }
  });
}
