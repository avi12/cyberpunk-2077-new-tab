import type { IncomingHttpHeaders } from "node:http";

const VERSION_PATTERN = /^(\d+(?:\.\d+)*)(?:-([0-9A-Za-z.-]+))?$/u;
const FIRST_BYTE_RANGE_PATTERN = /^bytes=0+-/u;
const BOT_USER_AGENT_PATTERN =
  /bot|crawl|spider|slurp|preview|facebookexternalhit|headless|lighthouse|monitor|pingdom|uptime|scanner|probe/iu;
const INSTALLER_EXTENSION = ".exe";
const SETUP_SUFFIX = "setup";

interface ParsedVersion {
  numbers: number[];
  prerelease: string | null;
}

function parseVersion(version: string) {
  const match = VERSION_PATTERN.exec(version);
  if (!match) {
    return null;
  }

  const [, numbersText = "", prerelease] = match;
  return {
    numbers: numbersText.split(".").map(Number),
    prerelease: prerelease ?? null
  };
}

function compareParsed({ left, right }: { left: ParsedVersion; right: ParsedVersion }) {
  const length = Math.max(left.numbers.length, right.numbers.length);
  for (let i = 0; i < length; i++) {
    const difference = (left.numbers[i] ?? 0) - (right.numbers[i] ?? 0);
    if (difference !== 0) {
      return difference;
    }
  }

  if (left.prerelease === right.prerelease) {
    return 0;
  }

  if (left.prerelease === null) {
    return 1;
  }

  if (right.prerelease === null) {
    return -1;
  }

  return left.prerelease < right.prerelease ? -1 : 1;
}

function versionsOf(feed: unknown) {
  const releases = typeof feed === "object" && feed !== null && "releases" in feed ? feed.releases : null;
  if (!Array.isArray(releases)) {
    return [];
  }

  const entries: unknown[] = releases;
  return entries.flatMap(release => {
    const hasVersion = typeof release === "object" && release !== null && "version" in release;
    return hasVersion && typeof release.version === "string" ? [release.version] : [];
  });
}

/**
 * The newest version in a parsed `releases.json`, by numeric semver order; null when none is valid. The server
 * image has no dependencies, so this reads the feed by hand rather than through zod
 */
export function findNewestVersion(feed: unknown) {
  let newest: {
    version: string;
    parsed: ParsedVersion;
  } | null = null;
  for (const version of versionsOf(feed)) {
    const parsed = parseVersion(version);
    if (parsed === null) {
      continue;
    }

    const isNewer =
      newest === null ||
      compareParsed({
        left: parsed,
        right: newest.parsed
      }) > 0;
    if (isNewer) {
      newest = {
        version,
        parsed
      };
    }
  }

  return newest?.version ?? null;
}

/** The setup exe pinned to one version, as the release puts it in the feed folder */
export function installerFileName({ releaseName, version }: { releaseName: string; version: string }) {
  return `${releaseName}-${version}${INSTALLER_EXTENSION}`;
}

/** True for `<release>-<version>.exe` and `<release>-setup.exe`: the only files that are counted */
export function isInstallerFileName({ releaseName, fileName }: { releaseName: string; fileName: string }) {
  const prefix = `${releaseName}-`;
  const isShaped = fileName.startsWith(prefix) && fileName.endsWith(INSTALLER_EXTENSION);
  if (!isShaped) {
    return false;
  }

  const middle = fileName.slice(prefix.length, -INSTALLER_EXTENSION.length);
  return middle === SETUP_SUFFIX || parseVersion(middle) !== null;
}

/** A request that is one real download: GET, from the first byte, not an obvious bot */
export function isCountableDownload({ method, headers }: { method: string | undefined; headers: IncomingHttpHeaders }) {
  const userAgent = headers["user-agent"] ?? "";
  const isFromFirstByte = headers.range === undefined || FIRST_BYTE_RANGE_PATTERN.test(headers.range);
  const isBot = userAgent === "" || BOT_USER_AGENT_PATTERN.test(userAgent);
  return method === "GET" && isFromFirstByte && !isBot;
}
