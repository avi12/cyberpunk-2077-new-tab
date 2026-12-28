import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

import { z } from "zod";

import { COMPANION_HOST_NAME } from "./shared.ts";
import { APP_DIRECTORY_ENV, IDENTITY_FILE_NAME, STORE_PACKAGE, VARIANT, VARIANT_FILE_NAME } from "./variants.ts";
import type { Variant } from "./variants.ts";

const IDENTITY_OVERRIDE_VARIABLE = "CYBER_JOURNEYS_IDENTITY";

const overrideSchema = z.object({
  appName: z.string().optional(),
  displayName: z.string().optional(),
  version: z.string().optional(),
  extensionId: z.string().optional(),
  isStoreBuild: z.boolean().optional(),
  updateFeedUrl: z.string().optional()
});

export const packageSchema = z.object({
  name: z.string(),
  version: z.string()
});

const variantSchema = z.object({ variant: z.enum(VARIANT) });

export const storeIdentitySchema = z.object({ displayName: z.string() });

export const extensionIdentitySchema = z.object({ extensionId: z.string() });

export type IdentityOverride = z.infer<typeof overrideSchema>;

const SOURCE_TO_COMPANION_ROOT = "../../../";
const BUNDLE_TO_COMPANION_ROOT = "../../";
const IS_BUNDLED = !import.meta.url.endsWith(".ts");
const companionRoot = new URL(IS_BUNDLED ? BUNDLE_TO_COMPANION_ROOT : SOURCE_TO_COMPANION_ROOT, import.meta.url);

function readJson({ root, relativePath }: { root: URL; relativePath: string }) {
  return JSON.parse(readFileSync(new URL(relativePath, root), "utf8"));
}

/**
 * Builds the identity from the repository files; `override` supplies any member a packaged build
 * embeds instead, and a member that is overridden is not read from disk
 */
export function loadIdentity({
  root = companionRoot,
  override = {},
  variant = VARIANT.STORE
}: {
  root?: URL;
  override?: IdentityOverride;
  variant?: Variant;
} = {}) {
  const hasAppIdentity = override.appName !== undefined && override.version !== undefined;
  const app = hasAppIdentity
    ? undefined
    : packageSchema.parse(
        readJson({
          root,
          relativePath: "package.json"
        })
      );
  const store =
    override.displayName === undefined
      ? storeIdentitySchema.parse(
          readJson({
            root,
            relativePath: "packaging/store-identity.json"
          })
        )
      : undefined;
  const extension =
    override.extensionId === undefined
      ? extensionIdentitySchema.parse(
          readJson({
            root,
            relativePath: "../extension-identity.json"
          })
        )
      : undefined;

  return {
    appName: override.appName ?? app?.name ?? "",
    displayName: override.displayName ?? store?.displayName ?? "",
    hostName: COMPANION_HOST_NAME,
    hostAlias: STORE_PACKAGE.HOST_ALIAS,
    variant,
    updateFeedUrl: override.updateFeedUrl ?? "",
    appDataFolder: "Cyber Journeys",
    hostFolder: "host",
    authorUrl: "https://avi12.com",
    version: override.version ?? app?.version ?? "",
    extensionId: override.extensionId ?? extension?.extensionId ?? "",
    isStoreBuild: override.isStoreBuild ?? false
  };
}

/** What the payload in the app folder `env` names says about itself; nothing for a run with no such folder */
export function readPayloadIdentity(env: NodeJS.ProcessEnv) {
  const appDirectory = env[APP_DIRECTORY_ENV];
  const identityFile = appDirectory === undefined ? "" : path.join(appDirectory, IDENTITY_FILE_NAME);
  const isUnpackaged = identityFile.length === 0 || !existsSync(identityFile);
  if (isUnpackaged) {
    return {};
  }

  return overrideSchema.parse(JSON.parse(readFileSync(identityFile, "utf8")));
}

function readOverride(env: NodeJS.ProcessEnv) {
  const text = env[IDENTITY_OVERRIDE_VARIABLE];
  const isTextIsMissing = text === undefined;
  if (isTextIsMissing) {
    return readPayloadIdentity(env);
  }

  return {
    ...readPayloadIdentity(env),
    ...overrideSchema.parse(JSON.parse(text))
  };
}

/** The variant the build wrote beside the launcher; a run without that file (a dev run) is the store variant */
export function readVariant(env: NodeJS.ProcessEnv = process.env) {
  const appDirectory = env[APP_DIRECTORY_ENV];
  const isUnpackaged = appDirectory === undefined || !existsSync(path.join(appDirectory, VARIANT_FILE_NAME));
  if (isUnpackaged) {
    return VARIANT.STORE;
  }

  return variantSchema.parse(JSON.parse(readFileSync(path.join(appDirectory, VARIANT_FILE_NAME), "utf8"))).variant;
}

export const IDENTITY = loadIdentity({
  override: readOverride(process.env),
  variant: readVariant()
});

export function localAppData(env: NodeJS.ProcessEnv = process.env) {
  return env["LOCALAPPDATA"] ?? path.join(homedir(), "AppData", "Local");
}

/** `%LOCALAPPDATA%\Cyber Journeys` */
export function appDataDirectory(env: NodeJS.ProcessEnv = process.env) {
  return path.join(localAppData(env), IDENTITY.appDataFolder);
}

/** `%LOCALAPPDATA%\Microsoft\WindowsApps\<alias>` */
export function aliasPath({ alias, env = process.env }: { alias: string; env?: NodeJS.ProcessEnv }) {
  return path.join(localAppData(env), "Microsoft", "WindowsApps", alias);
}
