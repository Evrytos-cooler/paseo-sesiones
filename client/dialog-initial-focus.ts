export interface NameInputHandle {
  focus(): void;
  isFocused?(): boolean;
  setSelectionRange?(start: number, end: number): void;
  setNativeProps?(props: { selection: { start: number; end: number } }): void;
  ownerDocument?: { activeElement: unknown };
}
interface Clock { schedule(work: () => void): () => void }
const clock: Clock = { schedule(work) { const frame = requestAnimationFrame(() => work()); return () => cancelAnimationFrame(frame); } };
/** Per-frame retry until the input paints or the user interacts. */
export function createDialogInitialFocus(scheduler: Clock = clock) {
  let input: NameInputHandle | null = null, selectLength: number | undefined;
  let cancel: (() => void) | undefined, done = false, paused = false, visibleLayout = false;
  const cancelPending = () => { cancel?.(); cancel = undefined; };
  const stop = () => { done = true; cancelPending(); };
  const start = () => {
    if (done || paused || cancel || !input || !visibleLayout) return;
    // Schedule one frame; the work re-triggers itself until focus lands.
    cancel = scheduler.schedule(() => {
      cancel = undefined;
      if (done || paused || !input || !visibleLayout) return;
      if (input.isFocused?.() || input.ownerDocument?.activeElement === input) { done = true; return; }
      input.focus();
      if (selectLength !== undefined) {
        if (input.setSelectionRange) input.setSelectionRange(0, selectLength);
        else input.setNativeProps?.({ selection: { start: 0, end: selectLength } });
      }
      // Retry next frame until focus lands or the user cancels.
      start();
    });
  };
  return {
    attach(node: NameInputHandle | null, selectionLength?: number) {
      input = node; selectLength = selectionLength;
      if (!node) { visibleLayout = false; cancelPending(); }
    },
    layout(width: number, height: number) {
      visibleLayout = width > 0 && height > 0;
      if (!visibleLayout) cancelPending(); else start();
    },
    interaction: stop,
    pause() { paused = true; cancelPending(); },
    resume() { paused = false; start(); },
    dispose() { stop(); input = null; visibleLayout = false; },
  };
}
