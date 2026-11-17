import { useRpc } from '@getpaseo/plugin/client';
import { settingsRpc } from '@getpaseo/plugin';
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { sessionPreferences } from '../shared/session-preferences';
import { createPreferenceStore, PreferenceValidationError } from './preference-store';
const rpc = settingsRpc(sessionPreferences.id);
const stores = new Map<string, ReturnType<typeof createPreferenceStore>>();
export function stopPreferenceStores() { stores.forEach(store => store.stop()); stores.clear(); }
export function usePreferences(hostId: string) {
  const read = useRpc(rpc.read), write = useRpc(rpc.write);
  const store = useMemo(() => {
    let store = stores.get(hostId);
    if (!store) {
      store = createPreferenceStore({
        read: async () => {
          const result = await read({});
          if (result.status !== 'ready') throw new PreferenceValidationError(result.error);
          const parsed = sessionPreferences.schema.safeParse(result.values);
          if (!parsed.success) throw new PreferenceValidationError(parsed.error.message);
          return { revision: result.revision, values: parsed.data };
        },
        write: async (values, revision) => {
          const result = await write({ values: { pinned: values.pinned, collapsed: values.collapsed }, revision });
          return result.status === 'saved' ? { ...result, values: sessionPreferences.schema.parse(result.values) } : result;
        },
      });
      stores.set(hostId, store);
    }
    return store;
  }, [hostId]);
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  useEffect(() => {
    void store.refresh();
    const timer = setInterval(() => void store.refresh(), 30_000);
    return () => clearInterval(timer);
  }, [store]);
  return { ...state, toggle: store.toggle, reload: store.retry };
}
