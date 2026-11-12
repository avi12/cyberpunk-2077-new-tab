import { VARIANT, VARIANTS } from "../src/core/variants.ts";
import type { Variant } from "../src/core/variants.ts";
import { readFileSync } from "node:fs";
import { z } from "zod";

const TEMPLATE_URL = new URL("AppxManifest.xml", import.meta.url);
const COMPANION_ROOT = new URL("../../", import.meta.url);
const PLACEHOLDER = /\{\{(?<name>[A-Z_]+)\}\}/g;
const MSIX_REVISION = "0";
const XML_ESCAPES = new Map([
  ["&", "&amp;"],
  ["<", "&lt;"],
  [">", "&gt;"],
  ["\"", "&quot;"]
]);

const packageSchema = z.object({
  version: z.string(),
  description: z.string()
});

const identitySchema = z.object({
  name: z.string(),
  publisher: z.string(),
  publisherDisplayName: z.string(),
  displayName: z.string()
});

/** What the standalone variant is signed as: the subject of the self-signed certificate the build mints */
export const STANDALONE_PUBLISHER = "CN=avi12";
const STANDALONE_DISPLAY_NAME_SUFFIX = " (standalone)";

export interface ManifestValues {
  name: string;
  trayAlias: string;
  hostAlias: string;
  publisher: string;
  publisherDisplayName: string;
  displayName: string;
  version: string;
  description: string;
}

export function escapeXml(text: string) {
  return text.replaceAll(/[&<>"]/g, character => XML_ESCAPES.get(character) ?? character);
}

function readJson(relativePath: string) {
  return JSON.parse(readFileSync(new URL(relativePath, COMPANION_ROOT), "utf8"));
}

/**
 * The values the manifest is built from, read from the files that own them (the C# build reads the same ones);
 * the standalone variant swaps the identity and the aliases and keeps everything else
 */
export function readManifestValues(variant: Variant = VARIANT.store) {
  const { version, description } = packageSchema.parse(readJson("package.json"));
  const identity = identitySchema.parse(readJson("packaging/store-identity.json"));
  const aliases = VARIANTS[variant];
  const isStandalone = variant === VARIANT.standalone;
  const values: ManifestValues = {
    ...identity,
    name: aliases.packageName,
    trayAlias: aliases.trayAlias,
    hostAlias: aliases.hostAlias,
    publisher: isStandalone ? STANDALONE_PUBLISHER : identity.publisher,
    displayName: isStandalone ? `${identity.displayName}${STANDALONE_DISPLAY_NAME_SUFFIX}` : identity.displayName,
    version,
    description
  };
  return values;
}

/** The package version: MSIX's four parts, the last reserved for the Store, so it stays 0 */
export function packageVersion(version: string) {
  return `${version}.${MSIX_REVISION}`;
}

/** The template with every placeholder replaced; a placeholder without a value throws */
export function buildManifest(values: ManifestValues = readManifestValues()) {
  const replacements = new Map([
    ["NAME", values.name],
    ["TRAY_ALIAS", values.trayAlias],
    ["HOST_ALIAS", values.hostAlias],
    ["PUBLISHER", values.publisher],
    ["PUBLISHER_DISPLAY_NAME", values.publisherDisplayName],
    ["DISPLAY_NAME", values.displayName],
    ["VERSION", packageVersion(values.version)],
    ["DESCRIPTION", values.description]
  ]);
  return readFileSync(TEMPLATE_URL, "utf8").replaceAll(PLACEHOLDER, (_match, name: string) => {
    const value = replacements.get(name);
    const isMissing = value === undefined || value.length === 0;
    if (isMissing) {
      throw new Error(`the manifest template names {{${name}}} and no value is given`);
    }

    return escapeXml(value);
  });
}
