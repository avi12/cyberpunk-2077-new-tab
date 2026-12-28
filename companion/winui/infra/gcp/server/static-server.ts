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

const TEXT_CONTENT_TYPE = "text/plain; charset=utf-8";
const JSON_CONTENT_TYPE = "application/json; charset=utf-8";
const CONTENT_TYPES: Record<string, string> = {
  ".json": JSON_CONTENT_TYPE,
  ".ps1": TEXT_CONTENT_TYPE,
  ".txt": TEXT_CONTENT_TYPE,
  ".zip": "application/zip",
  ".exe": "application/vnd.microsoft.portable-executable"
};
const DEFAULT_CONTENT_TYPE = "application/octet-stream";
const IMMUTABLE_CACHE_CONTROL = "public, max-age=31536000, immutable";
const REVALIDATED_CACHE_CONTROL = "no-cache";
const UNSTORED_CACHE_CONTROL = "no-store";
const COUNT_CACHE_CONTROL = "public, max-age=60";
const COUNT_ALLOWED_ORIGIN = "https://avi12.com";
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

function decodePathname(pathname: string) {
  try {
    return decodeURIComponent(pathname);
  } catch {
    return "";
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

/**
 * Reads one `Range: bytes=` header: a header in another unit, or with several ranges, is ignored (the whole
 * file is served); a malformed or unsatisfiable one is refused with null
 */
function parseRange({ header, size }: { header: string | undefined; size: number }) {
  const isIgnored = header === undefined || !header.startsWith(RANGE_UNIT) || header.includes(",");
  if (isIgnored) {
    return {
      isPartial: false,
      start: 0,
      end: size - 1
    };
  }

  const match = RANGE_PATTERN.exec(header);
  if (!match) {
    return null;
  }

  // `bytes=-N` asks for the last N bytes, so a header with neither number asks for none and is refused below
  const [, first = "", last = ""] = match;
  const isSuffix = first === "";
  const isToEnd = isSuffix || last === "";
  const start = isSuffix ? Math.max(0, size - Number(last)) : Number(first);
  const end = isToEnd ? size - 1 : Math.min(Number(last), size - 1);
  const isUnsatisfiable = start >= size || end < start;
  return isUnsatisfiable
    ? null
    : {
        isPartial: true,
        start,
        end
      };
}

function send({
  response,
  status,
  headers,
  body = ""
}: {
  response: ServerResponse;
  status: number;
  headers: Record<string, string>;
  body?: string;
}) {
  response.writeHead(status, {
    ...BASE_HEADERS,
    ...headers
  });
  response.end(body);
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
  send({
    response,
    status,
    headers: {
      "Content-Type": TEXT_CONTENT_TYPE,
      ...headers
    },
    body
  });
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

/** The file name of the newest setup exe in the feed folder; null when the feed or the exe is missing */
async function findNewestInstaller({ rootDirectory, prefix, releaseName }: FeedLocation) {
  const feedDirectory = resolve(rootDirectory, `.${prefix}`);
  try {
    const feed: unknown = JSON.parse(await readFile(resolve(feedDirectory, FEED_FILE), "utf8"));
    const version = findNewestVersion(feed);
    if (version === null) {
      return null;
    }

    const installer = installerFileName({
      releaseName,
      version
    });
    return (await findFile(resolve(feedDirectory, installer))) && installer;
  } catch {
    return null;
  }
}

async function redirectToNewestInstaller({ response, feed }: { response: ServerResponse; feed: FeedLocation }) {
  const installer = await findNewestInstaller(feed);
  if (installer === null) {
    sendText({
      response,
      status: STATUS.notFound,
      body: "No installer"
    });
    return;
  }

  send({
    response,
    status: STATUS.found,
    headers: {
      Location: `${feed.prefix}${installer}`,
      "Cache-Control": UNSTORED_CACHE_CONTROL
    }
  });
}

async function sendCount({ response, counter }: { response: ServerResponse; counter: DownloadCounter | undefined }) {
  const headers = {
    "Access-Control-Allow-Origin": COUNT_ALLOWED_ORIGIN
  };
  if (!counter) {
    send({
      response,
      status: STATUS.unavailable,
      headers
    });
    return;
  }

  const count = await counter.read().catch((error: unknown) => {
    console.error("Download count read failed", error);
    return null;
  });
  if (count === null) {
    send({
      response,
      status: STATUS.unavailable,
      headers: {
        ...headers,
        "Cache-Control": UNSTORED_CACHE_CONTROL
      }
    });
    return;
  }

  send({
    response,
    status: STATUS.ok,
    headers: {
      ...headers,
      "Content-Type": JSON_CONTENT_TYPE,
      "Cache-Control": COUNT_CACHE_CONTROL
    },
    body: JSON.stringify({ count })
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
  if (!range) {
    sendText({
      response,
      status: STATUS.rangeNotSatisfiable,
      headers: {
        "Content-Range": `bytes */${size}`
      }
    });
    return;
  }

  const { isPartial, start, end } = range;
  const length = end - start + 1;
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

  const hasNoBody = request.method === "HEAD" || length === 0;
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
    response.once("finish", () => {
      feed.counter?.increment().catch((error: unknown) => {
        console.error("Download count failed", error);
      });
    });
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
  const isLatest = decodedPathname === `${prefix}${ROUTE.LATEST}`;
  if (isLatest) {
    await redirectToNewestInstaller({
      response,
      feed
    });
    return;
  }

  const isCount = decodedPathname === `${prefix}${ROUTE.DOWNLOADS}`;
  if (isCount) {
    await sendCount({
      response,
      counter: feed.counter
    });
    return;
  }

  const requestedPath = resolve(rootDirectory, `.${decodedPathname}`);
  const isInFeed = decodedPathname.startsWith(prefix) && requestedPath.startsWith(rootDirectory + sep);
  const requestedFile = isInFeed ? await findFile(requestedPath) : null;
  if (!requestedFile) {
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
  counter?: DownloadCounter | undefined;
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
