import { z } from "zod";

import type { FileSystem } from "./context.ts";

const ORIGIN_PREFIX = "chrome-extension://";
const HOST_DESCRIPTION = "Reads Edge's local Copilot Journeys and tips for the Cyberpunk 2077 new tab";

const manifestShape = z.object({ path: z.string() });

export function isOrigin(argument: string) {
  return argument.startsWith(ORIGIN_PREFIX);
}

export function writeHostManifest({
  filePath,
  hostName,
  extensionIds,
  hostEntry,
  fs
}: {
  filePath: string;
  hostName: string;
  extensionIds: readonly string[];
  hostEntry: string;
  fs: FileSystem;
}) {
  const document = {
    name: hostName,
    description: HOST_DESCRIPTION,
    path: hostEntry,
    type: "stdio",
    // eslint-disable-next-line @typescript-eslint/naming-convention -- the manifest's own member name
    allowed_origins: extensionIds.map(extensionId => `${ORIGIN_PREFIX}${extensionId}/`)
  };
  fs.writeFileSync(filePath, `${JSON.stringify(document, null, 2)}\n`, { encoding: "utf8" });
}

export function hostEntryIn({ filePath, fs }: { filePath: string; fs: FileSystem }) {
  if (!fs.existsSync(filePath)) {
    return "";
  }

  try {
    const parsed = manifestShape.safeParse(JSON.parse(fs.readFileSync(filePath, "utf8")));
    return parsed.success ? parsed.data.path : "";
  } catch {
    return "";
  }
}
