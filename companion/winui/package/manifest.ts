import { readFileSync } from "node:fs";

import { z } from "zod";

import { COMPANION_HOST_NAME } from "#src/core/shared.ts";
import { STORE_PACKAGE } from "#src/core/variants.ts";

const TEMPLATE_URL = new URL("AppxManifest.xml", import.meta.url);
const COMPANION_ROOT = new URL("../../", import.meta.url);
const PLACEHOLDER = /\{\{(?<name>[A-Z_]+)\}\}/g;
const MSIX_REVISION = "0";
const XML_ESCAPES = new Map([
  ["&", "&amp;"],
  ["<", "&lt;"],
  [">", "&gt;"],
  ['"', "&quot;"]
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

export interface ManifestValues {
  name: string;
  trayAlias: string;
  hostAlias: string;
  hostName: string;
  publisher: string;
  publisherDisplayName: string;
  displayName: string;
  version: string;
  description: string;
}

function escapeXml(text: string) {
  return text.replaceAll(/[&<>"]/g, character => XML_ESCAPES.get(character) ?? character);
}

function readJson(relativePath: string) {
  return JSON.parse(readFileSync(new URL(relativePath, COMPANION_ROOT), "utf8"));
}

/**
 * The values the manifest is built from, read from the files that own them
 */
export function readManifestValues() {
  const { version, description } = packageSchema.parse(readJson("package.json"));
  const identity = identitySchema.parse(readJson("packaging/store-identity.json"));
  const values: ManifestValues = {
    ...identity,
    name: STORE_PACKAGE.PACKAGE_NAME,
    trayAlias: STORE_PACKAGE.TRAY_ALIAS,
    hostAlias: STORE_PACKAGE.HOST_ALIAS,
    hostName: COMPANION_HOST_NAME,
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
    ["HOST_NAME", values.hostName],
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
