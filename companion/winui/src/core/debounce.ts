/** A trailing debounce: every `restart` pushes the single call of `action` back by `milliseconds` */
export function createDebounce({ milliseconds, action }: { milliseconds: number; action: () => void }) {
  let timer: NodeJS.Timeout | undefined;

  return {
    restart() {
      clearTimeout(timer);
      timer = setTimeout(action, milliseconds);
    },
    cancel() {
      clearTimeout(timer);
    }
  };
}
