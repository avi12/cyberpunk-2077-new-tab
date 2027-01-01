import { untrack } from "svelte";

/**
 * One slot for async work whose answer is only wanted while nothing has replaced it: a second run, or
 * a `cancel`, overtakes the first. Whether something is running is read from here, never kept beside it.
 */
export class LatestRun {
  #running = $state.raw<AbortController | null>(null);

  get isRunning() {
    return this.#running !== null;
  }

  /** Untracked, so an effect that starts or cancels a run does not depend on the state it sets. */
  cancel() {
    untrack(() => this.#running)?.abort();
    this.#running = null;
  }

  /** Null once overtaken, whether the work then answered or threw. */
  async run<TAnswer>(work: (signal: AbortSignal) => Promise<TAnswer>) {
    this.cancel();
    const controller = new AbortController();
    this.#running = controller;

    try {
      const answer = await work(controller.signal);

      return controller.signal.aborted ? null : { answer };
    } catch (error) {
      if (controller.signal.aborted) {
        return null;
      }

      throw error;
    } finally {
      if (this.#running === controller) {
        this.#running = null;
      }
    }
  }
}
