import { join } from "node:path";

import { appDataDirectory } from "#src/core/identity.ts";
import type { IDENTITY } from "#src/core/identity.ts";
import { LAUNCHER_FILE_NAME, VARIANT } from "#src/core/variants.ts";

/**
 * Where a per-user standalone install looks for a newer version: the install root, the feed, the executable a
 * version folder holds and the root launcher that applies an update; any other build, or one made without a feed,
 * has none
 */
export function selfUpdateSource({
  identity,
  env = process.env
}: {
  identity: Pick<typeof IDENTITY, "variant" | "updateFeedUrl">;
  env?: NodeJS.ProcessEnv;
}) {
  const isSelfUpdating = identity.variant === VARIANT.STANDALONE && identity.updateFeedUrl.length > 0;
  if (!isSelfUpdating) {
    return undefined;
  }

  const root = appDataDirectory(env);
  return {
    root,
    feedUrl: identity.updateFeedUrl,
    executable: LAUNCHER_FILE_NAME,
    launcher: join(root, LAUNCHER_FILE_NAME)
  };
}
