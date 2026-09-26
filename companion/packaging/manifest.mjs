/**
 * Builds the package's `AppxManifest.xml`.
 *
 * It is generated rather than checked in because every value in it already lives somewhere else: the
 * version and the description in `companion/package.json`, the Store identity in
 * `store-identity.json`, and the executable's own name in the same `package.json` the build names
 * the assembly from.
 *
 * ## Why the executable is the entry point
 *
 * MSIX wants a real PE as an entry point, and the app is one: `dotnet/` builds a single `net48`
 * executable, so each entry point is that file with a word after it saying which job it is doing.
 * There is no interpreter to name, no script to find, and no path to derive at run time - which is
 * what the whole `uap10:Parameters` bootstrap here used to be for.
 *
 * ## Two keys the package must not virtualize
 *
 * Both are spelled out again below, and unavoidably: a manifest is built by Node, and the app that
 * writes these is C#, so this is the copy that has to agree rather than the one that decides. They
 * are `Install.cs` and `Startup.cs` respectively.
 */

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const PACKAGING_DIR = dirname(fileURLToPath(import.meta.url));
const COMPANION_DIR = join(PACKAGING_DIR, "..");

const { name, version, description } = JSON.parse(
  readFileSync(join(COMPANION_DIR, "package.json"), "utf8")
);
const identity = JSON.parse(readFileSync(join(PACKAGING_DIR, "store-identity.json"), "utf8"));

/** MSIX versions are four-part and the last one is reserved for the Store, so it stays 0. */
export const PACKAGE_VERSION = `${version}.0`;

export const { publisher: PUBLISHER, name: PACKAGE_NAME } = identity;

/** The one file in the payload, named after the same field the build names the assembly from. */
export const EXECUTABLE = `${name}.exe`;

/**
 * Windows 10 22H2, and the Store is what actually enforces it.
 *
 * The floor follows the browser rather than the app: Copilot Journeys is a feature of Microsoft
 * Edge, and Edge carries it on Windows 10 as well as 11, so a Windows 10 machine has journeys on
 * disk and every reason to want them read. 22H2 because it is the last Windows 10 there is, and so
 * the oldest build a reader is actually on.
 *
 * This used to say 24H2, on the argument that anything older was a browser with nothing to read.
 * That was simply wrong about Edge. What was true, and still is, is that the app has only been run
 * on Windows 11 - the Windows App SDK supports back to 1809, so nothing here is expected to break,
 * but Windows 10 is untested.
 *
 * The new tab does not second-guess this line. A page can tell Windows 11 from Windows 10 and no
 * finer, which is no use for a floor inside Windows 10, so the page asks only whether it is on
 * Windows at all and leaves the build to the Store.
 */
const MIN_WINDOWS = "10.0.19045.0";
const MAX_WINDOWS_TESTED = "10.0.26200.0";

const BRAND_YELLOW = "#FCF500";

/** Where the app writes, which the package must let out of its private copy - see `Identity.cs`. */
const APP_DATA_FOLDER = "Cyberpunk Journeys";

/** The pointer Edge reads to find the host manifest - see `EdgePaths.cs`. */
const NATIVE_MESSAGING_KEY =
  "HKCU\\Software\\Microsoft\\Edge\\NativeMessagingHosts\\com.avi12.cyberpunk_journeys";

/**
 * Where "Start with Windows" writes - see `Startup.cs`. Virtualized it would land in the package's
 * private hive, which the login session never reads, and the switch would silently do nothing.
 */
const RUN_KEY = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run";

/**
 * The aliases the package publishes. `HOST_ALIAS` is the one the app also names, in `Identity.cs`, because
 * `install` points Edge at it; the tray alias is only ever typed by a person, so it lives here alone.
 */
const HOST_ALIAS = "cyberpunk-journeys-host.exe";
const TRAY_ALIAS = "cyberpunk-journeys-tray.exe";

const VISUAL_ELEMENTS = {
  displayName: identity.displayName,
  description
};

/**
 * One entry point, doing both jobs, because what it was handed already says which one.
 *
 * A person launching it, the Start menu and the login task all arrive with nothing to say, which the
 * app reads as "be the tray". Edge arrives through the host alias and passes the calling extension's
 * origin, which it reads as "be a host". `Program.CommandFrom` is where that is decided.
 *
 * It used to be two `Application` entries, the host one carrying `AppListEntry="none"` so the Start
 * menu listed the app once rather than twice. That is a headless app, and the Store refuses one
 * without a `HeadlessAppBypass` waiver - so the host alias moved onto the listed entry point, where
 * the argument Edge spawns it with was telling the two apart anyway.
 *
 * Nothing carries `uap10:Parameters` any more. An alias launch drops it - measured, not assumed - so
 * the word would reach the tray and never the host, while "nothing at all" already means the tray.
 *
 * The startup task sits here rather than on an entry point of its own, because starting the app is
 * the whole of what a login needs to do. An earlier build had a `Reconnect` entry point running
 * `install` at login: it repointed Edge but left nothing running, so Edge was told no until somebody
 * launched the app by hand - and `install` reports what it did, which with no console at login is a
 * message box waiting on a click at every sign-in. The tray registers itself when it starts, so one
 * entry point does both jobs and neither of those happens.
 */
const APPLICATION = {
  id: "App",
  aliases: [TRAY_ALIAS, HOST_ALIAS],
  startupTask: {
    id: "CyberpunkJourneysApp",
    displayName: identity.displayName
  }
};

function visualElements() {
  return [
    `      <uap:VisualElements DisplayName="${VISUAL_ELEMENTS.displayName}"`,
    `        Description="${VISUAL_ELEMENTS.description}"`,
    `        BackgroundColor="${BRAND_YELLOW}"`,
    `        Square150x150Logo="assets\\Square150x150Logo.png"`,
    `        Square44x44Logo="assets\\Square44x44Logo.png"`,
    `        AppListEntry="default">`,
    `        <uap:DefaultTile Square71x71Logo="assets\\Square71x71Logo.png"`,
    `          Wide310x150Logo="assets\\Wide310x150Logo.png"/>`,
    "      </uap:VisualElements>"
  ];
}

function extensions({ aliases, startupTask }) {
  const entry = `Executable="${EXECUTABLE}" EntryPoint="Windows.FullTrustApplication"`;

  return [
    "      <Extensions>",
    `        <uap5:Extension Category="windows.appExecutionAlias" ${entry}>`,
    "          <uap5:AppExecutionAlias>",
    ...aliases.map(alias => `            <uap5:ExecutionAlias Alias="${alias}"/>`),
    "          </uap5:AppExecutionAlias>",
    "        </uap5:Extension>",
    `        <desktop:Extension Category="windows.startupTask" ${entry}>`,
    `          <desktop:StartupTask TaskId="${startupTask.id}" Enabled="true"`,
    `            DisplayName="${startupTask.displayName}"/>`,
    "        </desktop:Extension>",
    "      </Extensions>"
  ];
}

function application(app) {
  return [
    `    <Application Id="${app.id}" Executable="${EXECUTABLE}" EntryPoint="Windows.FullTrustApplication">`,
    ...visualElements(),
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
    `  xmlns:desktop="http://schemas.microsoft.com/appx/manifest/desktop/windows10"`,
    `  xmlns:virtualization="http://schemas.microsoft.com/appx/manifest/virtualization/windows10"`,
    `  xmlns:rescap="http://schemas.microsoft.com/appx/manifest/foundation/windows10/restrictedcapabilities"`,
    `  IgnorableNamespaces="uap uap5 desktop rescap">`,
    `  <Identity Name="${PACKAGE_NAME}" Publisher="${PUBLISHER}" Version="${PACKAGE_VERSION}"`,
    `    ProcessorArchitecture="x64"/>`,
    `  <Properties>`,
    `    <DisplayName>${identity.displayName}</DisplayName>`,
    `    <PublisherDisplayName>${identity.publisherDisplayName}</PublisherDisplayName>`,
    `    <Description>${description}</Description>`,
    `    <Logo>assets\\StoreLogo.png</Logo>`,
    // Without these, the writes land in the package's private copies - where Edge never looks for a
    // host, and where the login session never looks for a startup entry - and the app reports
    // success either way. The rest of it stays virtualized.
    `    <virtualization:FileSystemWriteVirtualization>`,
    `      <virtualization:ExcludedDirectories>`,
    `        <virtualization:ExcludedDirectory>$(KnownFolder:LocalAppData)\\${APP_DATA_FOLDER}</virtualization:ExcludedDirectory>`,
    `      </virtualization:ExcludedDirectories>`,
    `    </virtualization:FileSystemWriteVirtualization>`,
    `    <virtualization:RegistryWriteVirtualization>`,
    `      <virtualization:ExcludedKeys>`,
    `        <virtualization:ExcludedKey>${NATIVE_MESSAGING_KEY}</virtualization:ExcludedKey>`,
    `        <virtualization:ExcludedKey>${RUN_KEY}</virtualization:ExcludedKey>`,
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
    ...application(APPLICATION),
    `  </Applications>`,
    `</Package>`,
    ""
  ].join("\n");
}
