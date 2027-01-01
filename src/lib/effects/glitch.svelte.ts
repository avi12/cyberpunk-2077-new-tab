export const GLITCH_SHORT_MS = 100;
export const GLITCH_LONG_MS = 200;

export class Glitch {
  isActive = $state(false);
  #timer: ReturnType<typeof setTimeout> | undefined;

  fire({ durationMs = GLITCH_SHORT_MS }: { durationMs?: number } = {}) {
    clearTimeout(this.#timer);
    this.isActive = true;
    this.#timer = setTimeout(() => {
      this.isActive = false;
    }, durationMs);
  }

  stop() {
    clearTimeout(this.#timer);
    this.isActive = false;
  }
}
