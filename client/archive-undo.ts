// Undo window for archive actions. Each archive is an independent entry keyed by
// the session the user selected, so multiple archives stack instead of merging.
export const ARCHIVE_UNDO_MS = 5_000;
export interface ArchiveUndoEntry {
  serverId: string;
  rootId: string;
  memberIds: string[];
  name: string;
}
export function createArchiveUndoStore(clock = {
  schedule: (callback: () => void, ms: number) => setTimeout(callback, ms),
  cancel: (timer: ReturnType<typeof setTimeout>) => clearTimeout(timer),
}) {
  let pending: ArchiveUndoEntry[] = [];
  const timers = new Map<ArchiveUndoEntry, ReturnType<typeof setTimeout>>();
  const listeners = new Set<() => void>();
  function publish() { for (const listener of listeners) listener(); }
  function scheduleExpiry(entry: ArchiveUndoEntry) {
    const timer = clock.schedule(() => {
      timers.delete(entry);
      pending = pending.filter(item => item !== entry);
      publish();
    }, ARCHIVE_UNDO_MS);
    timers.set(entry, timer);
  }
  return {
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    getPending: () => pending,
    stage(entry: ArchiveUndoEntry) {
      pending = [...pending, entry];
      scheduleExpiry(entry);
      publish();
    },
    undo(entry: ArchiveUndoEntry): ArchiveUndoEntry | undefined {
      const timer = timers.get(entry); if (timer) clock.cancel(timer); timers.delete(entry);
      const target = pending.find(item => item === entry);
      pending = pending.filter(item => item !== entry);
      publish();
      return target;
    },
    dismiss(entry: ArchiveUndoEntry) {
      const timer = timers.get(entry); if (timer) clock.cancel(timer); timers.delete(entry);
      pending = pending.filter(item => item !== entry);
      publish();
    },
    clear() { for (const timer of timers.values()) clock.cancel(timer); timers.clear(); pending = []; publish(); },
  };
}
// Shared by panels in this host's plugin installation, so navigation does not cancel the window.
export const archiveUndoStore = createArchiveUndoStore();
