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

const SOURCE_TO_COMPANION_ROOT = "../../../";
const BUNDLE_TO_COMPANION_ROOT = "../../";
const IS_BUNDLED = !import.meta.url.endsWith(".ts");
const companionRoot = new URL(IS_BUNDLED ? BUNDLE_TO_COMPANION_ROOT : SOURCE_TO_COMPANION_ROOT, import.meta.url);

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
  override?: z.infer<typeof overrideSchema>;
  variant?: Variant;
} = {}) {
  function readJson(relativePath: string) {
    return JSON.parse(readFileSync(new URL(relativePath, root), "utf8"));
  }

  return {
    appName: override.appName ?? packageSchema.parse(readJson("package.json")).name,
    displayName:
      override.displayName ?? storeIdentitySchema.parse(readJson("packaging/store-identity.json")).displayName,
    hostName: COMPANION_HOST_NAME,
    hostAlias: STORE_PACKAGE.HOST_ALIAS,
    variant,
    updateFeedUrl: override.updateFeedUrl ?? "",
    appDataFolder: "Cyber Journeys",
    hostFolder: "host",
    authorUrl: "https://avi12.com",
    version: override.version ?? packageSchema.parse(readJson("package.json")).version,
    extensionId:
      override.extensionId ?? extensionIdentitySchema.parse(readJson("../extension-identity.json")).extensionId,
    isStoreBuild: override.isStoreBuild ?? false
  };
}

/** A file the build wrote beside the launcher, in the app folder `env` names; a dev run has neither */
function readBuildFile({ env, name, fallback }: { env: NodeJS.ProcessEnv; name: string; fallback: unknown }) {
  const appDirectory = env[APP_DIRECTORY_ENV];
  const isPresent = appDirectory !== undefined && existsSync(path.join(appDirectory, name));

  return isPresent ? JSON.parse(readFileSync(path.join(appDirectory, name), "utf8")) : fallback;
}

/** What the payload in the app folder `env` names says about itself; nothing for a run with no such folder */
export function readPayloadIdentity(env: NodeJS.ProcessEnv) {
  return overrideSchema.parse(
    readBuildFile({
      env,
      name: IDENTITY_FILE_NAME,
      fallback: {}
    })
  );
}

function readOverride(env: NodeJS.ProcessEnv) {
  return {
    ...readPayloadIdentity(env),
    ...overrideSchema.parse(JSON.parse(env[IDENTITY_OVERRIDE_VARIABLE] ?? "{}"))
  };
}

/** The variant the build wrote beside the launcher; a run without that file (a dev run) is the store variant */
export function readVariant(env: NodeJS.ProcessEnv = process.env) {
  return variantSchema.parse(
    readBuildFile({
      env,
      name: VARIANT_FILE_NAME,
      fallback: {
        variant: VARIANT.STORE
      }
    })
  ).variant;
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
