import { createReadStream } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { basename, extname, resolve, sep } from "node:path";

import { findNewestVersion, installerFileName, isCountableDownload, isInstallerFileName } from "./downloads.ts";

const STATUS = {
  ok: 200,
  partialContent: 206,
  found: 302,
  notFound: 404,
  methodNotAllowed: 405,
  rangeNotSatisfiable: 416,
  serverError: 500,
  unavailable: 503
} as const;

const CONTENT_TYPES: Record<string, string> = {
  ".json": "application/json; charset=utf-8",
  ".ps1": "text/plain; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".zip": "application/zip",
  ".exe": "application/vnd.microsoft.portable-executable"
};
const DEFAULT_CONTENT_TYPE = "application/octet-stream";
const TEXT_CONTENT_TYPE = "text/plain; charset=utf-8";
const IMMUTABLE_CACHE_CONTROL = "public, max-age=31536000, immutable";
const REVALIDATED_CACHE_CONTROL = "no-cache";
const UNSTORED_CACHE_CONTROL = "no-store";
const COUNT_CACHE_CONTROL = "public, max-age=60";
const COUNT_ALLOWED_ORIGIN = "https://avi12.com";
const JSON_CONTENT_TYPE = "application/json; charset=utf-8";
const ROUTE = {
  LATEST: "latest",
  DOWNLOADS: "downloads"
} as const;
const FEED_FILE = "releases.json";
const SERVABLE_METHODS = ["GET", "HEAD"];
const HEALTH_PATH = "/health";
const RANGE_UNIT = "bytes=";
const RANGE_PATTERN = /^bytes=(\d*)-(\d*)$/u;
const BASE_HEADERS = {
  "Accept-Ranges": "bytes",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow"
};

const RANGE = {
  FULL: "full",
  PARTIAL: "partial",
  UNSATISFIABLE: "unsatisfiable"
} as const;

const UNSATISFIABLE_RANGE = {
  kind: RANGE.UNSATISFIABLE,
  start: 0,
  end: 0
};

function decodePathname(pathname: string) {
  try {
    return decodeURIComponent(pathname);
  } catch {
    return null;
  }
}

async function findFile(filePath: string) {
  try {
    const stats = await stat(filePath);
    return stats.isFile() ? stats : null;
  } catch {
    return null;
  }
}

function suffixRange({ suffix, size }: { suffix: number; size: number }) {
  const isEmpty = suffix === 0 || size === 0;
  if (isEmpty) {
    return UNSATISFIABLE_RANGE;
  }

  return {
    kind: RANGE.PARTIAL,
    start: Math.max(0, size - suffix),
    end: size - 1
  };
}

function boundedRange({ first, last, size }: { first: string; last: string; size: number }) {
  const start = Number(first);
  const requestedEnd = last === "" ? size - 1 : Number(last);
  const isOutside = start >= size || requestedEnd < start;
  if (isOutside) {
    return UNSATISFIABLE_RANGE;
  }

  return {
    kind: RANGE.PARTIAL,
    start,
    end: Math.min(requestedEnd, size - 1)
  };
}

/**
 * Reads one `Range: bytes=` header: a header in another unit, or with several ranges, is ignored (the whole
 * file is served); a malformed or unsatisfiable one is refused
 */
function parseRange({ header, size }: { header: string | undefined; size: number }) {
  const isIgnored = header === undefined || !header.startsWith(RANGE_UNIT) || header.includes(",");
  if (isIgnored) {
    return {
      kind: RANGE.FULL,
      start: 0,
      end: size - 1
    };
  }

  const match = RANGE_PATTERN.exec(header);
  const [, first = "", last = ""] = match ?? [];
  const isMalformed = match === null || (first === "" && last === "");
  if (isMalformed) {
    return UNSATISFIABLE_RANGE;
  }

  const isSuffix = first === "";
  if (isSuffix) {
    return suffixRange({
      suffix: Number(last),
      size
    });
  }

  return boundedRange({
    first,
    last,
    size
  });
}

function sendText({
  response,
  status,
  headers = {},
  body = ""
}: {
  response: ServerResponse;
  status: number;
  headers?: Record<string, string>;
  body?: string;
}) {
  response.writeHead(status, {
    ...BASE_HEADERS,
    "Content-Type": TEXT_CONTENT_TYPE,
    ...headers
  });
  response.end(body);
}

function cacheControlOf(filePath: string) {
  return filePath.endsWith(".zip") ? IMMUTABLE_CACHE_CONTROL : REVALIDATED_CACHE_CONTROL;
}

/** Counts setup exe downloads; the server never waits on `increment` */
interface DownloadCounter {
  increment: () => Promise<void>;
  read: () => Promise<number>;
}

interface FeedLocation {
  rootDirectory: string;
  prefix: string;
  releaseName: string;
  counter: DownloadCounter | undefined;
}

async function readNewestVersion(feedPath: string) {
  try {
    const feed: unknown = JSON.parse(await readFile(feedPath, "utf8"));
    return findNewestVersion(feed);
  } catch {
    return null;
  }
}

async function redirectToNewestInstaller({ response, feed }: { response: ServerResponse; feed: FeedLocation }) {
  const feedDirectory = resolve(feed.rootDirectory, `.${feed.prefix}`);
  const version = await readNewestVersion(resolve(feedDirectory, FEED_FILE));
  const installer =
    version === null
      ? null
      : installerFileName({
          releaseName: feed.releaseName,
          version
        });
  const installerStats = installer === null ? null : await findFile(resolve(feedDirectory, installer));
  const isMissing = installer === null || installerStats === null;
  if (isMissing) {
    sendText({
      response,
      status: STATUS.notFound,
      body: "No installer"
    });
    return;
  }

  response.writeHead(STATUS.found, {
    ...BASE_HEADERS,
    Location: `${feed.prefix}${installer}`,
    "Cache-Control": UNSTORED_CACHE_CONTROL
  });
  response.end();
}

async function sendCount({ response, counter }: { response: ServerResponse; counter: DownloadCounter | undefined }) {
  const headers = {
    ...BASE_HEADERS,
    "Access-Control-Allow-Origin": COUNT_ALLOWED_ORIGIN
  };
  if (!counter) {
    response.writeHead(STATUS.unavailable, headers);
    response.end();
    return;
  }

  const count = await counter.read().catch((error: unknown) => {
    console.error("Download count read failed", error);
    return null;
  });
  if (count === null) {
    response.writeHead(STATUS.unavailable, {
      ...headers,
      "Cache-Control": UNSTORED_CACHE_CONTROL
    });
    response.end();
    return;
  }

  response.writeHead(STATUS.ok, {
    ...headers,
    "Content-Type": JSON_CONTENT_TYPE,
    "Cache-Control": COUNT_CACHE_CONTROL
  });
  response.end(JSON.stringify({ count }));
}

function countDownload(counter: DownloadCounter | undefined) {
  counter?.increment().catch((error: unknown) => {
    console.error("Download count failed", error);
  });
}

function streamFile({
  request,
  response,
  filePath,
  size,
  feed
}: {
  request: IncomingMessage;
  response: ServerResponse;
  filePath: string;
  size: number;
  feed: FeedLocation;
}) {
  const range = parseRange({
    header: request.headers.range,
    size
  });
  const isUnsatisfiable = range.kind === RANGE.UNSATISFIABLE;
  if (isUnsatisfiable) {
    sendText({
      response,
      status: STATUS.rangeNotSatisfiable,
      headers: {
        "Content-Range": `bytes */${size}`
      }
    });
    return;
  }

  const isPartial = range.kind === RANGE.PARTIAL;
  const { start, end } = range;
  const length = isPartial ? end - start + 1 : size;
  const partialHeaders: Record<string, string> = isPartial ? { "Content-Range": `bytes ${start}-${end}/${size}` } : {};
  const fileName = basename(filePath);
  const isInstaller = isInstallerFileName({
    releaseName: feed.releaseName,
    fileName
  });
  const attachmentHeaders: Record<string, string> = isInstaller
    ? { "Content-Disposition": `attachment; filename="${fileName}"` }
    : {};
  response.writeHead(isPartial ? STATUS.partialContent : STATUS.ok, {
    ...BASE_HEADERS,
    ...partialHeaders,
    ...attachmentHeaders,
    "Cache-Control": cacheControlOf(filePath),
    "Content-Length": length,
    "Content-Type": CONTENT_TYPES[extname(filePath)] ?? DEFAULT_CONTENT_TYPE
  });

  const isHead = request.method === "HEAD";
  const isEmpty = length === 0;
  const hasNoBody = isHead || isEmpty;
  if (hasNoBody) {
    response.end();
    return;
  }

  const isCounted =
    isInstaller &&
    isCountableDownload({
      method: request.method,
      headers: request.headers
    });
  if (isCounted) {
    response.once("finish", () => countDownload(feed.counter));
  }

  const fileStream = createReadStream(filePath, {
    start,
    end
  });
  fileStream.on("error", error => {
    console.error("Feed file read failed", error);
    response.destroy();
  });
  response.on("close", () => fileStream.destroy());
  fileStream.pipe(response);
}

async function handleRequest({
  request,
  response,
  feed
}: {
  request: IncomingMessage;
  response: ServerResponse;
  feed: FeedLocation;
}) {
  const { rootDirectory, prefix } = feed;
  const isMethodServable = SERVABLE_METHODS.includes(request.method ?? "");
  if (!isMethodServable) {
    sendText({
      response,
      status: STATUS.methodNotAllowed,
      headers: {
        allow: SERVABLE_METHODS.join(", ")
      }
    });
    return;
  }

  const { pathname } = new URL(request.url ?? "/", "http://localhost");
  const isHealthCheck = pathname === HEALTH_PATH;
  if (isHealthCheck) {
    sendText({
      response,
      status: STATUS.ok,
      body: request.method === "HEAD" ? "" : "ok"
    });
    return;
  }

  const decodedPathname = decodePathname(pathname);
  const isUnderPrefix = decodedPathname !== null && decodedPathname.startsWith(prefix);
  const route = isUnderPrefix ? decodedPathname.slice(prefix.length) : null;
  if (route === ROUTE.LATEST) {
    await redirectToNewestInstaller({
      response,
      feed
    });
    return;
  }

  if (route === ROUTE.DOWNLOADS) {
    await sendCount({
      response,
      counter: feed.counter
    });
    return;
  }

  const requestedPath = isUnderPrefix ? resolve(rootDirectory, `.${decodedPathname}`) : null;
  const isInsideRoot = requestedPath !== null && requestedPath.startsWith(rootDirectory + sep);
  const requestedFile = isInsideRoot ? await findFile(requestedPath) : null;
  const isMissing = requestedPath === null || requestedFile === null;
  if (isMissing) {
    sendText({
      response,
      status: STATUS.notFound,
      body: "Not found"
    });
    return;
  }

  streamFile({
    request,
    response,
    filePath: requestedPath,
    size: requestedFile.size,
    feed
  });
}

/**
 * The update feed's whole web server: files of `rootDirectory` under `/<token>/<app>/` only, `/health`, nothing
 * else (no listing, no fallback page), with Range support for the updater's resumed downloads; under the prefix,
 * `latest` redirects to the newest pinned setup exe and `downloads` answers `{"count":N}`, the setup exe GETs that
 * `counter` has counted (none: 503)
 */
export function createUpdateServer({
  rootDirectory,
  token,
  app,
  releaseName,
  counter
}: {
  rootDirectory: string;
  token: string;
  app: string;
  releaseName: string;
  counter?: DownloadCounter;
}) {
  const feed = {
    rootDirectory: resolve(rootDirectory),
    prefix: `/${token}/${app}/`,
    releaseName,
    counter
  };
  return createServer((request, response) => {
    handleRequest({
      request,
      response,
      feed
    }).catch(error => {
      console.error("Feed request failed", error);

      if (!response.headersSent) {
        response.writeHead(STATUS.serverError);
      }

      response.end();
    });
  });
}
