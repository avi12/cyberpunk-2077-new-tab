/** A trailing debounce: every `restart` pushes the single call of `action` back by `milliseconds` */
export function createDebounce({ milliseconds, action }: {
  milliseconds: number;
  action: () => void;
}) {
  let timer: NodeJS.Timeout | undefined;

  function cancel() {
    clearTimeout(timer);
    timer = undefined;
  }

  function restart() {
    clearTimeout(timer);
    timer = setTimeout(action, milliseconds);
  }

  return {
    restart,
    cancel
  };
}
