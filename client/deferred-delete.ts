// Permanent deletion starts only after the undo window. Never retry uncertain deletes.
export const UNDO_DELETE_MS = 5_000;
export interface DeleteTarget { clave: string; }
export function createDeferredDelete<T extends DeleteTarget>(clock = {
  schedule: (callback: () => void, ms: number) => setTimeout(callback, ms),
  cancel: (timer: ReturnType<typeof setTimeout>) => clearTimeout(timer),
  now: () => Date.now(),
}) {
  type Entry = { item: T; remove(): Promise<void> };
  type Job = { entries: Entry[]; expiresAt: number; timer: ReturnType<typeof setTimeout> };
  let job: Job | null = null;
  const hidden = new Set<string>();
  const listeners = new Set<() => void>();
  let snapshot = { pending: [] as readonly T[], expiresAt: 0, hidden: new Set<string>(), errors: [] as string[] };
  function publish(errors = snapshot.errors) {
    snapshot = { pending: job?.entries.map(entry => entry.item) ?? [], expiresAt: job?.expiresAt ?? 0, hidden: new Set(hidden), errors };
    for (const listener of listeners) listener();
  }
  function undo() {
    if (!job) return;
    clock.cancel(job.timer);
    for (const { item } of job.entries) hidden.delete(item.clave);
    job = null;
    publish();
  }
  return {
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    getSnapshot: () => snapshot,
    undo,
    clearErrors() { publish([]); },
    stage<Item extends T>(items: readonly Item[], remove: (item: Item) => Promise<void>) {
      const unique = [...new Map(items.map(item => [item.clave, item])).values()].filter(item => !hidden.has(item.clave));
      if (!unique.length) return false;
      // Repeated deletes merge into one toast and restart its five-second undo window.
      const entries = [...(job?.entries ?? []), ...unique.map(item => ({ item, remove: () => remove(item) }))];
      if (job) clock.cancel(job.timer);
      for (const item of unique) hidden.add(item.clave);
      const scheduled: Job = { entries, expiresAt: clock.now() + UNDO_DELETE_MS, timer: undefined as unknown as ReturnType<typeof setTimeout> };
      job = scheduled;
      scheduled.timer = clock.schedule(() => {
        if (job !== scheduled) return;
        job = null;
        publish();
        void (async () => {
          const errors: string[] = [];
          for (const entry of entries) {
            try { await entry.remove(); }
            catch (error) {
              hidden.delete(entry.item.clave);
              errors.push(error instanceof Error ? error.message : String(error));
            }
          }
          // Successful IDs stay hidden while the directory subscription catches up.
          publish([...snapshot.errors, ...errors]);
        })();
      }, UNDO_DELETE_MS);
      publish();
      return true;
    },
  };
}
// Shared by panels in this host's plugin installation, so navigation does not cancel deletion.
export const sessionDeletes = createDeferredDelete<DeleteTarget>();
