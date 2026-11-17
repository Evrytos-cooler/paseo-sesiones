/** A retained, cached observation shared by every Sessions panel for one host. */
export function createSharedSource<T>(initial: T) {
  let value = initial, users = 0, stop: (() => void) | undefined, idle: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => value,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    update(next: T | ((current: T) => T)) { value = typeof next === 'function' ? (next as (current: T) => T)(value) : next; listeners.forEach(listener => listener()); },
    retain(start: () => (() => void)) {
      users++; if (idle) clearTimeout(idle); idle = undefined;
      if (!stop) stop = start();
      let released = false;
      return () => {
        if (released) return; released = true;
        if (--users === 0) idle = setTimeout(() => { idle = undefined; stop?.(); stop = undefined; }, 30_000);
      };
    },
    dispose() { if (idle) clearTimeout(idle); idle = undefined; stop?.(); stop = undefined; listeners.clear(); },
  };
}
