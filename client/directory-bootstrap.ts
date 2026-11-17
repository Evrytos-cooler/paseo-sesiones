/** Owned observations replay the first snapshot in subscribe(); older adapters may not. */
export function createBootstrapDelivery<T>(initial: T, receive: (snapshot: T, bootstrap: boolean) => void) {
  let pending = true;
  const snapshot = (value: T) => { const bootstrap = pending; pending = false; receive(value, bootstrap); };
  return { snapshot, finish() { if (pending) snapshot(initial); } };
}
