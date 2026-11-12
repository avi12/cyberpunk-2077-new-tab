import { buildManifest, packageVersion } from "../../package/manifest.ts";
import { readManifestValues, STANDALONE_PUBLISHER } from "../../package/manifest.ts";
import type { ManifestValues } from "../../package/manifest.ts";
import assert from "node:assert/strict";
import { test } from "node:test";

const VALUES: ManifestValues = {
  trayAlias: "cyber-journeys-tray.exe",
  hostAlias: "cyber-journeys-host.exe",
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

interface XmlNode {
  tag: string;
  attributes: Map<string, string>;
  children: XmlNode[];
  text: string;
}

function createNode({ tag, attributes }: {
  tag: string;
  attributes: string;
}) {
  const pairs = [...attributes.matchAll(ATTRIBUTE)].map(pair => [pair.groups?.["key"] ?? "", pair.groups?.["value"] ?? ""] as const);
  const node: XmlNode = {
    tag,
    attributes: new Map(pairs),
    children: [],
    text: ""
  };
  return node;
}

function parse(xml: string) {
  const root = createNode({
    tag: "#document",
    attributes: ""
  });
  const stack = [root];
  const body = xml.replaceAll(/<\?[\s\S]*?\?>|<!--[\s\S]*?-->/g, "");
  for (const match of body.matchAll(TOKEN)) {
    const { closing, tag, attributes, selfClosing, text } = match.groups ?? {};
    const parent = stack.at(-1);
    assert.ok(parent, "the manifest is balanced");

    const isText = text !== undefined;
    if (isText) {
      parent.text += text.trim();
      continue;
    }

    const isClosing = closing === "/";
    if (isClosing) {
      stack.pop();
      continue;
    }

    const node = createNode({
      tag: tag ?? "",
      attributes: attributes ?? ""
    });
    parent.children.push(node);

    const isOpen = selfClosing !== "/";
    if (isOpen) {
      stack.push(node);
    }
  }

  assert.equal(stack.length, 1, "the manifest is well formed");
  return root;
}

function descendants(root: XmlNode) {
  const found: XmlNode[] = [];
  const pending = [...root.children];
  for (const node of pending) {
    found.push(node);
    pending.push(...node.children);
  }

  return found;
}

function find(tag: string) {
  return descendants(manifest).filter(node => node.tag === tag);
}

function only(tag: string) {
  const [first, ...others] = find(tag);
  assert.ok(first, `${tag} exists`);
  assert.equal(others.length, 0, `${tag} is unique`);
  return first;
}

const manifest = parse(buildManifest(VALUES));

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
  assert.deepEqual(find("virtualization:ExcludedDirectory").map(node => node.text), [String.raw`$(KnownFolder:LocalAppData)\Cyber Journeys\host`]);
  assert.deepEqual(find("virtualization:ExcludedKey").map(node => node.text), [String.raw`HKCU\Software\Microsoft\Edge\NativeMessagingHosts\com.avi12.cyber_journeys`]);
});

test("the capabilities are runFullTrust and unvirtualizedResources", () => {
  assert.deepEqual(find("rescap:Capability").map(node => node.attributes.get("Name")), ["runFullTrust", "unvirtualizedResources"]);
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
  assert.deepEqual(find("uap5:ExecutionAlias").map(node => node.attributes.get("Alias")), ["cyber-journeys-tray.exe", "cyber-journeys-host.exe"]);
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
  assert.throws(() => buildManifest({
    ...VALUES,
    description: ""
  }), /DESCRIPTION/);
});

test("the real values fill every placeholder", () => {
  assert.doesNotMatch(buildManifest(), /\{\{/);
});

test("the store values are the Store listing's own", () => {
  const values = readManifestValues();
  assert.equal(values.name, "avi12.CyberpunkJourneys");
  assert.equal(values.publisher, "CN=D2BFC8D1-2861-4675-B017-532DF9D0F1D2");
  assert.deepEqual([values.trayAlias, values.hostAlias], ["cyber-journeys-tray.exe", "cyber-journeys-host.exe"]);
});

const STANDALONE = readManifestValues("standalone");
const STANDALONE_XML = buildManifest(STANDALONE);
const standalone = parse(STANDALONE_XML);

function standaloneOnly(tag: string) {
  const [first, ...others] = descendants(standalone).filter(node => node.tag === tag);
  assert.ok(first, `${tag} exists`);
  assert.equal(others.length, 0);
  return first;
}

test("the standalone identity is distinct, signed as CN=avi12 and never the Store's publisher", () => {
  const identity = standaloneOnly("Identity");
  assert.equal(identity.attributes.get("Name"), "avi12.CyberpunkJourneys.Standalone");
  assert.equal(identity.attributes.get("Publisher"), STANDALONE_PUBLISHER);
  assert.equal(STANDALONE_PUBLISHER, "CN=avi12");
  assert.equal(standaloneOnly("DisplayName").text, "Cyber Journeys (standalone)");
  assert.doesNotMatch(STANDALONE_XML, /D2BFC8D1/u);
});

test("the standalone aliases differ from the Store's", () => {
  assert.deepEqual(
    descendants(standalone).filter(node => node.tag === "uap5:ExecutionAlias").map(node => node.attributes.get("Alias")),
    ["cyber-journeys-standalone-tray.exe", "cyber-journeys-standalone-host.exe"]
  );
});

test("everything else is the Store manifest: startup task, virtualization, capabilities, dependency", () => {
  const storeValues = readManifestValues();
  const storeXml = buildManifest(storeValues);
  const swapped = storeXml
    .replaceAll(storeValues.name, STANDALONE.name)
    .replaceAll(storeValues.publisher, STANDALONE.publisher)
    .replaceAll(`>${storeValues.displayName}<`, `>${STANDALONE.displayName}<`)
    .replaceAll(`DisplayName="${storeValues.displayName}"`, `DisplayName="${STANDALONE.displayName}"`)
    .replaceAll(storeValues.trayAlias, STANDALONE.trayAlias)
    .replaceAll(storeValues.hostAlias, STANDALONE.hostAlias);
  assert.equal(swapped, STANDALONE_XML);
});
