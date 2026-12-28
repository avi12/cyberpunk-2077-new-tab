import assert from "node:assert/strict";
import { test } from "node:test";

import { buildManifest, packageVersion, readManifestValues } from "#package/manifest.ts";
import type { ManifestValues } from "#package/manifest.ts";

const VALUES: ManifestValues = {
  trayAlias: "cyber-journeys-tray.exe",
  hostAlias: "cyber-journeys-host.exe",
  hostName: "com.avi12.cyber_journeys",
  name: "avi12.CyberpunkJourneys",
  publisher: "CN=D2BFC8D1-2861-4675-B017-532DF9D0F1D2",
  publisherDisplayName: "avi12",
  displayName: "Cyber Journeys",
  version: "1.2.3",
  description: "Reads <journeys> & tips"
};
const ESCAPED_DESCRIPTION = "Reads &lt;journeys&gt; &amp; tips";
const TOKEN = /<(?<closing>\/?)(?<tag>[\w:]+)(?<attributes>[^>]*?)(?<selfClosing>\/?)>|(?<text>[^<]+)/g;
const ATTRIBUTE = /(?<key>[\w:]+)="(?<value>[^"]*)"/g;

interface XmlElement {
  tag: string;
  attributes: Map<string, string>;
  text: string;
}

/** Every element of a well formed document */
function parse(xml: string) {
  const elements: XmlElement[] = [];
  const open: XmlElement[] = [];
  const body = xml.replaceAll(/<\?[\s\S]*?\?>|<!--[\s\S]*?-->/g, "");
  for (const { groups = {} } of body.matchAll(TOKEN)) {
    const { closing, tag = "", attributes = "", selfClosing, text } = groups;
    if (text?.trim()) {
      const parent = open.at(-1);
      assert.ok(parent, "the manifest is balanced");
      parent.text += text.trim();
    }

    if (closing) {
      assert.equal(open.pop()?.tag, tag, "the manifest is well formed");
    }

    const isElement = tag !== "" && !closing;
    if (isElement) {
      const element = {
        tag,
        attributes: new Map(
          [...attributes.matchAll(ATTRIBUTE)].map(pair => [pair.groups?.["key"] ?? "", pair.groups?.["value"] ?? ""])
        ),
        text: ""
      };
      elements.push(element);

      if (!selfClosing) {
        open.push(element);
      }
    }
  }

  assert.equal(open.length, 0, "the manifest is well formed");
  return elements;
}

const elements = parse(buildManifest(VALUES));

function find(tag: string) {
  return elements.filter(element => element.tag === tag);
}

function only(tag: string) {
  const [first, ...others] = find(tag);
  assert.ok(first, `${tag} exists`);
  assert.equal(others.length, 0, `${tag} is unique`);
  return first;
}

test("the version is the package's plus a reserved zero", () => {
  assert.equal(packageVersion("1.2.3"), "1.2.3.0");
});

test("the identity matches the Store listing", () => {
  const identity = only("Identity");
  assert.equal(identity.attributes.get("Name"), "avi12.CyberpunkJourneys");
  assert.equal(identity.attributes.get("Publisher"), "CN=D2BFC8D1-2861-4675-B017-532DF9D0F1D2");
  assert.equal(identity.attributes.get("Version"), "1.2.3.0");
  assert.equal(identity.attributes.get("ProcessorArchitecture"), "x64");
  assert.equal(only("DisplayName").text, "Cyber Journeys");
  assert.equal(only("PublisherDisplayName").text, "avi12");
  assert.equal(only("Logo").text, String.raw`assets\StoreLogo.png`);
});

test("the description is escaped in Properties and on the tile", () => {
  assert.equal(only("Description").text, ESCAPED_DESCRIPTION);
  assert.equal(only("uap:VisualElements").attributes.get("Description"), ESCAPED_DESCRIPTION);
});

test("the one folder and the one key are not virtualized", () => {
  assert.deepEqual(
    find("virtualization:ExcludedDirectory").map(element => element.text),
    [String.raw`$(KnownFolder:LocalAppData)\Cyber Journeys\host`]
  );
  assert.deepEqual(
    find("virtualization:ExcludedKey").map(element => element.text),
    [String.raw`HKCU\Software\Microsoft\Edge\NativeMessagingHosts\com.avi12.cyber_journeys`]
  );
});

test("the capabilities are runFullTrust and unvirtualizedResources", () => {
  assert.deepEqual(
    find("rescap:Capability").map(element => element.attributes.get("Name")),
    ["runFullTrust", "unvirtualizedResources"]
  );
});

test("one application runs the launcher as a full trust app", () => {
  const application = only("Application");
  assert.equal(application.attributes.get("Id"), "App");
  assert.equal(application.attributes.get("Executable"), "cyber-journeys.exe");
  assert.equal(application.attributes.get("EntryPoint"), "Windows.FullTrustApplication");
  const visual = only("uap:VisualElements");
  assert.equal(visual.attributes.get("BackgroundColor"), "#FCF500");
  assert.equal(visual.attributes.get("AppListEntry"), "default");
});

test("both aliases and the startup task belong to the launcher", () => {
  assert.deepEqual(
    find("uap5:ExecutionAlias").map(element => element.attributes.get("Alias")),
    ["cyber-journeys-tray.exe", "cyber-journeys-host.exe"]
  );
  const task = only("desktop:StartupTask");
  assert.equal(task.attributes.get("TaskId"), "CyberJourneysApp");
  assert.equal(task.attributes.get("Enabled"), "true");
  for (const extension of [...find("uap5:Extension"), ...find("desktop:Extension")]) {
    assert.equal(extension.attributes.get("Executable"), "cyber-journeys.exe");
  }
});

test("the Windows App Runtime is declared and the virtualization namespace is not ignorable", () => {
  const dependency = only("PackageDependency");
  assert.equal(dependency.attributes.get("Name"), "Microsoft.WindowsAppRuntime.2");
  assert.equal(dependency.attributes.get("MinVersion"), "2.2.0.0");
  const family = only("TargetDeviceFamily");
  assert.equal(family.attributes.get("Name"), "Windows.Desktop");
  assert.equal(family.attributes.get("MinVersion"), "10.0.19045.0");
  assert.equal(family.attributes.get("MaxVersionTested"), "10.0.26200.0");
  assert.equal(only("Package").attributes.get("IgnorableNamespaces"), "uap uap5 desktop rescap");
});

test("a missing value is refused", () => {
  assert.throws(
    () =>
      buildManifest({
        ...VALUES,
        description: ""
      }),
    /DESCRIPTION/
  );
});

test("the real values fill every placeholder", () => {
  assert.doesNotMatch(buildManifest(), /\{\{/);
});

test("the store values are the Store listing's own", () => {
  const values = readManifestValues();
  assert.equal(values.name, "avi12.CyberpunkJourneys");
  assert.equal(values.publisher, "CN=D2BFC8D1-2861-4675-B017-532DF9D0F1D2");
  assert.equal(values.hostName, "com.avi12.cyber_journeys");
  assert.deepEqual([values.trayAlias, values.hostAlias], ["cyber-journeys-tray.exe", "cyber-journeys-host.exe"]);
});
