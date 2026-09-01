/**
 * Builds the package's `AppxManifest.xml`.
 *
 * It is generated rather than checked in because every value in it already lives somewhere else:
 * the version and the description in `companion/package.json`, the Store identity in
 * `store-identity.json`, and the way Node is asked to run a script - the one string this whole
 * package turns on - right here, once, for all three entry points.
 *
 * ## Why `node.exe` is the executable
 *
 * MSIX wants a real PE as an entry point, and this app is JavaScript. Rather than ship a launcher
 * stub, each entry point *is* `node.exe`, told which script to run through `uap10:Parameters`.
 * A parameter cannot name an absolute path - the install directory carries the package's full name,
 * which changes with every version - and a relative one would resolve against whatever working
 * directory the caller happened to have. So the bootstrap derives the script from `process.execPath`
 * instead, which is the copy of `node.exe` sitting in the package next to `src/`.
 */

import { nodeArguments } from "../src/bootstrap.mjs";
import { NATIVE_MESSAGING_KEY } from "../src/edge-paths.mjs";
import { APP_DATA_FOLDER, HOST_ALIAS } from "../src/identity.mjs";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const PACKAGING_DIR = dirname(fileURLToPath(import.meta.url));
const COMPANION_DIR = join(PACKAGING_DIR, "..");

const { version, description } = JSON.parse(
  readFileSync(join(COMPANION_DIR, "package.json"), "utf8")
);
const identity = JSON.parse(readFileSync(join(PACKAGING_DIR, "store-identity.json"), "utf8"));

/** MSIX versions are four-part and the last one is reserved for the Store, so it stays 0. */
export const PACKAGE_VERSION = `${version}.0`;

export const { publisher: PUBLISHER, name: PACKAGE_NAME } = identity;

/** `uap10:Parameters` needs 2004; the rest of the manifest is older than that. */
const MIN_WINDOWS = "10.0.19041.0";
const MAX_WINDOWS_TESTED = "10.0.26100.0";

const BRAND_YELLOW = "#FCF500";

/** The same arguments the launcher uses, with the snippet quoted for an XML attribute. */
function bootstrap({ script, args = [] }) {
  return nodeArguments({
    script,
    args,
    quote: "&quot;"
  });
}

const VISUAL_ELEMENTS = {
  displayName: identity.displayName,
  description
};

/**
 * One job per entry point, so none of them has to read an argument to know what it is. `Connect` is
 * the one a person launches; `Reconnect` is the same work after an update, when the install
 * directory has moved and the paths baked into the host manifest no longer point anywhere; `Host`
 * is what Edge spawns down a pipe.
 */
const APPLICATIONS = [
  {
    id: "Connect",
    parameters: bootstrap({
      script: "cli.mjs",
      args: ["install", "--packaged", "--hold"]
    }),
    listed: true
  },
  {
    id: "Reconnect",
    parameters: bootstrap({
      script: "cli.mjs",
      args: ["install", "--packaged"]
    }),
    listed: false,
    startupTask: {
      id: "CyberpunkJourneysReconnect",
      displayName: `${identity.displayName} - reconnect to Edge`
    }
  },
  {
    id: "Host",
    parameters: bootstrap({ script: "host.mjs" }),
    listed: false,
    alias: HOST_ALIAS
  }
];

function visualElements({ listed }) {
  return [
    `      <uap:VisualElements DisplayName="${VISUAL_ELEMENTS.displayName}"`,
    `        Description="${VISUAL_ELEMENTS.description}"`,
    `        BackgroundColor="${BRAND_YELLOW}"`,
    `        Square150x150Logo="assets\\Square150x150Logo.png"`,
    `        Square44x44Logo="assets\\Square44x44Logo.png"`,
    `        AppListEntry="${listed ? "default" : "none"}">`,
    `        <uap:DefaultTile Square71x71Logo="assets\\Square71x71Logo.png"`,
    `          Wide310x150Logo="assets\\Wide310x150Logo.png"/>`,
    "      </uap:VisualElements>"
  ];
}

function extensions({ alias, startupTask }) {
  if (!alias && !startupTask) {
    return [];
  }

  const entry = `Executable="node.exe" EntryPoint="Windows.FullTrustApplication"`;
  const aliasLines = alias
    ? [
      `        <uap5:Extension Category="windows.appExecutionAlias" ${entry}>`,
      "          <uap5:AppExecutionAlias>",
      `            <uap5:ExecutionAlias Alias="${alias}"/>`,
      "          </uap5:AppExecutionAlias>",
      "        </uap5:Extension>"
    ]
    : [];
  const startupLines = startupTask
    ? [
      `        <desktop:Extension Category="windows.startupTask" ${entry}>`,
      `          <desktop:StartupTask TaskId="${startupTask.id}" Enabled="true"`,
      `            DisplayName="${startupTask.displayName}"/>`,
      "        </desktop:Extension>"
    ]
    : [];

  return ["      <Extensions>", ...aliasLines, ...startupLines, "      </Extensions>"];
}

function application(app) {
  return [
    `    <Application Id="${app.id}" Executable="node.exe" EntryPoint="Windows.FullTrustApplication"`,
    `      uap10:Parameters="${app.parameters}">`,
    ...visualElements(app),
    ...extensions(app),
    "    </Application>"
  ];
}

export function buildManifest() {
  return [
    `<?xml version="1.0" encoding="utf-8"?>`,
    `<Package`,
    `  xmlns="http://schemas.microsoft.com/appx/manifest/foundation/windows10"`,
    `  xmlns:uap="http://schemas.microsoft.com/appx/manifest/uap/windows10"`,
    `  xmlns:uap5="http://schemas.microsoft.com/appx/manifest/uap/windows10/5"`,
    `  xmlns:uap10="http://schemas.microsoft.com/appx/manifest/uap/windows10/10"`,
    `  xmlns:desktop="http://schemas.microsoft.com/appx/manifest/desktop/windows10"`,
    `  xmlns:virtualization="http://schemas.microsoft.com/appx/manifest/virtualization/windows10"`,
    `  xmlns:rescap="http://schemas.microsoft.com/appx/manifest/foundation/windows10/restrictedcapabilities"`,
    `  IgnorableNamespaces="uap uap5 uap10 desktop rescap">`,
    `  <Identity Name="${PACKAGE_NAME}" Publisher="${PUBLISHER}" Version="${PACKAGE_VERSION}"`,
    `    ProcessorArchitecture="x64"/>`,
    `  <Properties>`,
    `    <DisplayName>${identity.displayName}</DisplayName>`,
    `    <PublisherDisplayName>${identity.publisherDisplayName}</PublisherDisplayName>`,
    `    <Description>${description}</Description>`,
    `    <Logo>assets\\StoreLogo.png</Logo>`,
    // Without these two, both writes land in the package's private copies, where Edge cannot see
    // them - and the install reports success either way. The rest of the app stays virtualized.
    `    <virtualization:FileSystemWriteVirtualization>`,
    `      <virtualization:ExcludedDirectories>`,
    `        <virtualization:ExcludedDirectory>$(KnownFolder:LocalAppData)\\${APP_DATA_FOLDER}</virtualization:ExcludedDirectory>`,
    `      </virtualization:ExcludedDirectories>`,
    `    </virtualization:FileSystemWriteVirtualization>`,
    `    <virtualization:RegistryWriteVirtualization>`,
    `      <virtualization:ExcludedKeys>`,
    `        <virtualization:ExcludedKey>${NATIVE_MESSAGING_KEY}</virtualization:ExcludedKey>`,
    `      </virtualization:ExcludedKeys>`,
    `    </virtualization:RegistryWriteVirtualization>`,
    `  </Properties>`,
    `  <Dependencies>`,
    `    <TargetDeviceFamily Name="Windows.Desktop" MinVersion="${MIN_WINDOWS}"`,
    `      MaxVersionTested="${MAX_WINDOWS_TESTED}"/>`,
    `  </Dependencies>`,
    `  <Resources>`,
    `    <Resource Language="en-us"/>`,
    `  </Resources>`,
    `  <Capabilities>`,
    `    <rescap:Capability Name="runFullTrust"/>`,
    `    <rescap:Capability Name="unvirtualizedResources"/>`,
    `  </Capabilities>`,
    `  <Applications>`,
    ...APPLICATIONS.flatMap(application),
    `  </Applications>`,
    `</Package>`,
    ""
  ].join("\n");
}
