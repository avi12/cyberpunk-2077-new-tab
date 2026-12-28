import { describeError } from "#src/core/errors.ts";

import { resolveContext } from "./context.ts";
import type { SetupOptions } from "./context.ts";
import { hostEntryIn, writeHostManifest } from "./host-manifest.ts";
import { setStartWithWindows } from "./startup.ts";

export interface InstallState {
  readonly isInstalled: boolean;
  readonly registeredManifestPath: string;
  readonly manifestPath: string;
  readonly hostEntry: string;
  readonly isPackaged: boolean;
  readonly extensionId: string;
  describe(): string;
}

export type InstallOptions = SetupOptions & { extraExtensionIds?: string[] };

function describeState({
  isInstalled,
  registeredManifestPath
}: {
  isInstalled: boolean;
  registeredManifestPath: string;
}) {
  if (isInstalled) {
    return "connected to Edge";
  }

  return registeredManifestPath.length === 0
    ? "not connected to Edge - nothing is registered"
    : `not connected to Edge - Edge points at ${registeredManifestPath}`;
}

/**
 * What Edge would find right now, read back from the registry and the
 * manifest rather than assumed
 */
export function readInstall(options: SetupOptions = {}) {
  const context = resolveContext(options);
  const registeredManifestPath = context.registry.readDefault(context.nativeMessagingKey) ?? "";
  const hostEntry = hostEntryIn({
    filePath: context.manifestPath,
    fs: context.fs
  });
  const isRegisteredHere = registeredManifestPath === context.manifestPath;
  const isInstalled = isRegisteredHere && hostEntry.length > 0 && context.fs.existsSync(hostEntry);
  const state: InstallState = {
    isInstalled,
    registeredManifestPath,
    manifestPath: context.manifestPath,
    hostEntry,
    isPackaged: context.isPackaged,
    extensionId: context.identity.extensionId,
    describe: () =>
      describeState({
        isInstalled,
        registeredManifestPath
      })
  };
  return state;
}

/**
 * Writes the host manifest, points Edge's native messaging key at it and
 * answers with what Edge would find afterwards; throws when a write fails
 */
export function perform(options: InstallOptions = {}) {
  const context = resolveContext(options);
  const extensionIds = [context.identity.extensionId, ...(options.extraExtensionIds ?? [])];
  context.fs.mkdirSync(context.hostDirectory, { recursive: true });
  const hostEntry = context.isPackaged ? context.aliasPathOf(context.identity.hostAlias) : context.executablePath;
  writeHostManifest({
    filePath: context.manifestPath,
    hostName: context.identity.hostName,
    extensionIds,
    hostEntry,
    fs: context.fs
  });
  context.registry.setDefault(context.nativeMessagingKey, context.manifestPath);
  return readInstall(options);
}

/**
 * `perform` with the outcome said in a sentence instead of thrown: the host
 * entry on success, the error message on failure
 */
export function tryPerform(options: InstallOptions = {}) {
  try {
    return {
      ok: true as const,
      detail: perform(options).hostEntry
    };
  } catch (error) {
    return {
      ok: false as const,
      detail: describeError(error)
    };
  }
}

/**
 * Removes Edge's key, the app's own key and the manifest, and an unpackaged build's login entry (a deliberate difference from the C# app,
 * which left it); both already gone is fine
 */
export function remove(options: SetupOptions = {}) {
  const context = resolveContext(options);
  context.registry.deleteKey(context.nativeMessagingKey);
  context.registry.deleteKey(context.settingsKey);

  if (context.fs.existsSync(context.manifestPath)) {
    context.fs.rmSync(context.manifestPath);
  }

  setStartWithWindows({
    isEnabled: false,
    options
  });
}
