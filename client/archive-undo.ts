// Undo window for archive actions. Archiving hides rows immediately and starts
// background work; unlike deletion, the archive itself is already running, so
// Undo must cancel the job and restore members that were archived in time.
export const ARCHIVE_UNDO_MS = 5_000;
export interface ArchiveUndoEntry {
  serverId: string;
  rootId: string;
  memberIds: string[];
}
export function createArchiveUndoStore(clock = {
  schedule: (callback: () => void, ms: number) => setTimeout(callback, ms),
  cancel: (timer: ReturnType<typeof setTimeout>) => clearTimeout(timer),
}) {
  let pending: ArchiveUndoEntry[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Set<() => void>();
  function publish() { for (const listener of listeners) listener(); }
  function clearTimer() { if (timer) { clock.cancel(timer); timer = undefined; } }
  return {
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    getPending: () => pending,
    stage(entry: ArchiveUndoEntry) {
      pending = [...pending.filter(item => item.serverId !== entry.serverId || item.rootId !== entry.rootId), entry];
      clearTimer();
      timer = clock.schedule(() => { pending = []; timer = undefined; publish(); }, ARCHIVE_UNDO_MS);
      publish();
    },
    undo(): ArchiveUndoEntry[] {
      clearTimer();
      const restored = pending;
      pending = [];
      publish();
      return restored;
    },
    clear() { clearTimer(); pending = []; publish(); },
  };
}
// Shared by panels in this host's plugin installation, so navigation does not cancel the window.
export const archiveUndoStore = createArchiveUndoStore();
