export class PreferenceValidationError extends Error {}
export interface Preferences { pinned: string[]; collapsed: Record<string, boolean> }
interface Port {
  read(): Promise<{ revision: string; values: Preferences }>;
  write(values: Preferences, revision: string): Promise<
    { status: 'saved'; revision: string; values: Preferences } |
    { status: 'conflict' } | { status: 'invalid'; error: string }>;
}
export function createPreferenceStore(port: Port) {
  let remote: Preferences = { pinned: [], collapsed: { archivadas: true } }, revision = '';
  const pending = new Map<string, boolean>(), listeners = new Set<() => void>();
  let state = { values: remote, ready: false, saving: false, error: null as string | null, invalid: false };
  let work: Promise<void> | null = null, timer: ReturnType<typeof setTimeout> | undefined, failures = 0, stopped = false;
  const publish = (patch: Partial<typeof state> = {}) => {
    state = { ...state, ...patch, values: { ...remote, collapsed: { ...remote.collapsed, ...Object.fromEntries(pending) } } };
    listeners.forEach(listener => listener());
  };
  const read = async () => { const result = await port.read(); remote = result.values; revision = result.revision; publish({ ready: true }); };
  const schedule = () => {
    if (stopped || state.invalid || timer) return;
    timer = setTimeout(() => { timer = undefined; void sync(); }, Math.min(30_000, 500 * 2 ** Math.min(failures++, 6)));
  };
  function sync() {
    if (work) return work;
    if (stopped) return Promise.resolve();
    work = Promise.resolve().then(async () => {
      publish({ saving: pending.size > 0 });
      try {
        // Always rebase on the latest host document; never overwrite another client's groups.
        await read();
        while (pending.size && !stopped) {
          const batch = new Map(pending);
          const values = { ...remote, collapsed: { ...remote.collapsed, ...Object.fromEntries(batch) } };
          const result = await port.write(values, revision);
          if (result.status === 'conflict') { await read(); throw new Error('Preferences changed on another client. Retrying automatically.'); }
          if (result.status === 'invalid') { publish({ invalid: true }); throw new Error(result.error); }
          remote = result.values; revision = result.revision;
          for (const [key, value] of batch) if (pending.get(key) === value) pending.delete(key);
          publish();
        }
        failures = 0; publish({ error: null, invalid: false });
      } catch (error) { publish({ error: error instanceof Error ? error.message : String(error), invalid: state.invalid || error instanceof PreferenceValidationError }); schedule(); }
      finally { publish({ saving: false }); }
    }).finally(() => { work = null; });
    return work;
  }
  return {
    getSnapshot: () => state,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    toggle(key: string) { pending.set(key, !state.values.collapsed[key]); publish(); void sync(); },
    refresh: sync,
    retry() { if (timer) clearTimeout(timer); timer = undefined; publish({ invalid: false }); return sync(); },
    stop() { stopped = true; if (timer) clearTimeout(timer); timer = undefined; listeners.clear(); },
  };
}
