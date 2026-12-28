import { randomUUID } from "node:crypto";

import { z } from "zod";

import { IDENTITY } from "#src/core/identity.ts";
import { createGuard } from "#src/core/zod-guard.ts";
import { settingsKey } from "#src/setup/context.ts";
import { createRegistry } from "#src/setup/registry.ts";
import type { Registry } from "#src/setup/registry.ts";
import { selfUpdateSource } from "#src/setup/self-update.ts";

// avi12.com shows how many copies installed from the download are in use: each running copy reports a random ID of
// its own, made once and kept, and nothing else; the Store and Steam builds never report

const ACTIVE_USERS_URL = "https://avi12.com/api/cyber-journeys-active";
const INSTALL_ID_VALUE = "InstallId";
const FIRST_PING_DELAY_MILLISECONDS = 60_000;
// Under half the site's 24 hour window, so a copy left running never drops out
const PING_INTERVAL_MILLISECONDS = 21_600_000;
const isInstallId = createGuard(z.uuidv4());

/** This install's ID, made and kept on first use: a random UUID that stays until the app is uninstalled */
export function readInstallId(registry: Pick<Registry, "readValue" | "setValue"> = createRegistry()) {
  const key = settingsKey();
  const stored = registry.readValue(key, INSTALL_ID_VALUE);
  if (isInstallId(stored)) {
    return stored;
  }

  const id = randomUUID();
  registry.setValue(key, INSTALL_ID_VALUE, id);
  return id;
}

/** Reports one install as in use; a failure is ignored, the next tick reports again */
export async function sendActivePing({ id, send = fetch }: { id: string; send?: typeof fetch }) {
  await send(ACTIVE_USERS_URL, {
    method: "POST",
    headers: {
      "content-type": "application/json"
    },
    body: JSON.stringify({ id })
  }).catch(() => undefined);
}

/**
 * Reports a standalone install as in use a minute after start, then every six hours; the Store and Steam builds and a
 * build with no feed (a dev run, a test) never report
 *
 * @returns A function that stops the reports, or undefined when this build does not report
 */
export function startActivePings({
  isReporting = selfUpdateSource({ identity: IDENTITY }) !== undefined,
  readId = () => readInstallId(),
  send = fetch
}: {
  isReporting?: boolean;
  readId?: () => string;
  send?: typeof fetch;
} = {}) {
  if (!isReporting) {
    return undefined;
  }

  function ping() {
    try {
      void sendActivePing({
        id: readId(),
        send
      });
    } catch {
      // The registry could not be read: the next tick tries again
    }
  }

  const first = setTimeout(ping, FIRST_PING_DELAY_MILLISECONDS);
  const repeating = setInterval(ping, PING_INTERVAL_MILLISECONDS);
  first.unref();
  repeating.unref();
  return () => {
    clearTimeout(first);
    clearInterval(repeating);
  };
}
