import { setTimeout as sleep } from "node:timers/promises";

export const STEP_MILLISECONDS = 20_000;
const POLL_MILLISECONDS = 200;

/** Polls until `probe` answers something but false, reading a throw as "not yet"; the last throw is the timeout's cause */
export async function until<Value>({
  describe = "the condition",
  probe,
  timeoutMilliseconds = STEP_MILLISECONDS
}: {
  describe?: string;
  probe(): Value | false;
  timeoutMilliseconds?: number;
}) {
  const deadline = Date.now() + timeoutMilliseconds;
  let cause: unknown = undefined;
  while (Date.now() < deadline) {
    try {
      const found = probe();
      if (found !== false) {
        return found;
      }
    } catch (error) {
      cause = error;
    }

    await sleep(POLL_MILLISECONDS);
  }

  throw new Error(`timed out waiting for ${describe}`, { cause });
}
