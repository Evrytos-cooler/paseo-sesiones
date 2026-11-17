export interface ProviderPreferences { providers: Record<string, string> }
interface Port {
  read(): Promise<{ revision: string; values: ProviderPreferences }>;
  write(values: ProviderPreferences, revision: string): Promise<
    { status: 'saved'; revision: string; values: ProviderPreferences } |
    { status: 'conflict' } | { status: 'invalid'; error: string }>;
}
export class InvalidProviderPreferences extends Error {}
export function createProviderPreferenceStore(port: Port) {
  let remote: ProviderPreferences = { providers: {} }, revision = '';
  const pending = new Map<string, string>(), listeners = new Set<() => void>();
  let state = { values: remote, ready: false, saving: false, refreshing: false, error: null as string | null, invalid: false };
  let work: Promise<void> | null = null, timer: ReturnType<typeof setTimeout> | undefined, failures = 0, stopped = false;
  const publish = (patch: Partial<typeof state> = {}) => {
    state = { ...state, ...patch, values: { providers: { ...remote.providers, ...Object.fromEntries(pending) } } };
    listeners.forEach(listener => listener());
  };
  const read = async () => { const result = await port.read(); remote = result.values; revision = result.revision; publish({ ready: true }); };
  function sync() {
    if (work) return work;
    if (stopped) return Promise.resolve();
    work = Promise.resolve().then(async () => {
      publish({ saving: pending.size > 0, refreshing: true });
      try {
        await read();
        while (pending.size && !stopped) {
          const batch = new Map(pending);
          const result = await port.write({ providers: { ...remote.providers, ...Object.fromEntries(batch) } }, revision);
          if (result.status === 'conflict') { await read(); throw Error('Provider preferences changed; retrying automatically.'); }
          if (result.status === 'invalid') throw new InvalidProviderPreferences(result.error);
          remote = result.values; revision = result.revision;
          for (const [key, value] of batch) if (pending.get(key) === value) pending.delete(key);
          publish();
        }
        failures = 0; publish({ error: null, invalid: false });
      } catch (error) {
        publish({ error: error instanceof Error ? error.message : String(error), invalid: error instanceof InvalidProviderPreferences });
        if (!stopped && !state.invalid && !timer) timer = setTimeout(() => { timer = undefined; void sync(); }, Math.min(30_000, 500 * 2 ** Math.min(failures++, 6)));
      } finally { publish({ saving: false, refreshing: false }); }
    }).finally(() => { work = null; });
    return work;
  }
  return {
    getSnapshot: () => state,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    set(key: string, provider: string) { pending.set(key, provider); publish(); void sync(); },
    refresh: sync,
    retry() { if (timer) clearTimeout(timer); timer = undefined; publish({ invalid: false }); return sync(); },
    stop() { stopped = true; if (timer) clearTimeout(timer); listeners.clear(); },
  };
}
