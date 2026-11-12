import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { z } from "zod";

const IDENTITY_OVERRIDE_VARIABLE = "CYBER_JOURNEYS_IDENTITY";

const overrideSchema = z.object({
  appName: z.string().optional(),
  displayName: z.string().optional(),
  version: z.string().optional(),
  extensionId: z.string().optional(),
  isStoreBuild: z.boolean().optional()
});

const packageSchema = z.object({
  name: z.string(),
  version: z.string()
});

const storeIdentitySchema = z.object({ displayName: z.string() });

const extensionIdentitySchema = z.object({ extensionId: z.string() });

export type IdentityOverride = z.infer<typeof overrideSchema>;

const SOURCE_TO_COMPANION_ROOT = "../../../";
const BUNDLE_TO_COMPANION_ROOT = "../../";
const IS_BUNDLED = !import.meta.url.endsWith(".ts");
const companionRoot = new URL(IS_BUNDLED ? BUNDLE_TO_COMPANION_ROOT : SOURCE_TO_COMPANION_ROOT, import.meta.url);

function readJson({ root, relativePath }: {
  root: URL;
  relativePath: string;
}) {
  return JSON.parse(readFileSync(new URL(relativePath, root), "utf8"));
}

/**
 * Builds the identity from the repository files; `override` supplies any member a packaged build
 * embeds instead, and a member that is overridden is not read from disk
 */
export function loadIdentity({ root = companionRoot, override = {} }: {
  root?: URL;
  override?: IdentityOverride;
} = {}) {
  const hasAppIdentity = override.appName !== undefined && override.version !== undefined;
  const app = hasAppIdentity ? undefined : packageSchema.parse(
    readJson({
      root,
      relativePath: "package.json"
    })
  );
  const store = override.displayName === undefined
    ? storeIdentitySchema.parse(
      readJson({
        root,
        relativePath: "packaging/store-identity.json"
      })
    )
    : undefined;
  const extension = override.extensionId === undefined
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
    hostName: "com.avi12.cyber_journeys",
    hostAlias: "cyber-journeys-host.exe",
    appDataFolder: "Cyber Journeys",
    hostFolder: "host",
    authorUrl: "https://avi12.com",
    version: override.version ?? app?.version ?? "",
    extensionId: override.extensionId ?? extension?.extensionId ?? "",
    isStoreBuild: override.isStoreBuild ?? false
  };
}

function readOverride(env: NodeJS.ProcessEnv) {
  const text = env[IDENTITY_OVERRIDE_VARIABLE];
  const isTextIsMissing = text === undefined;
  if (isTextIsMissing) {
    return {};
  }

  return overrideSchema.parse(JSON.parse(text));
}

export const IDENTITY = loadIdentity({ override: readOverride(process.env) });

export function localAppData(env: NodeJS.ProcessEnv = process.env) {
  return env["LOCALAPPDATA"] ?? path.join(homedir(), "AppData", "Local");
}

/** `%LOCALAPPDATA%\Cyber Journeys` */
export function appDataDirectory(env: NodeJS.ProcessEnv = process.env) {
  return path.join(localAppData(env), IDENTITY.appDataFolder);
}

/** `%LOCALAPPDATA%\Microsoft\WindowsApps\<alias>` */
// eslint-disable-next-line no-restricted-syntax -- the signature is fixed by docs/parity-plan.md
export function aliasPath(alias: string, env: NodeJS.ProcessEnv = process.env) {
  return path.join(localAppData(env), "Microsoft", "WindowsApps", alias);
}
