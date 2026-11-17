import { useRpc } from '@getpaseo/plugin/client';
import { settingsRpc } from '@getpaseo/plugin';
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { workspaceDefaults } from '../shared/workspace-defaults';
import { createProviderPreferenceStore, InvalidProviderPreferences } from './provider-preference-store';
const rpc = settingsRpc(workspaceDefaults.id);
const stores = new Map<string, ReturnType<typeof createProviderPreferenceStore>>();
export function stopWorkspaceDefaultStores() { stores.forEach(store => store.stop()); stores.clear(); }
export function useWorkspaceDefaults(hostId: string) {
  const read = useRpc(rpc.read), write = useRpc(rpc.write);
  const store = useMemo(() => {
    let store = stores.get(hostId);
    if (!store) {
      store = createProviderPreferenceStore({
        read: async () => {
          const result = await read({});
          if (result.status !== 'ready') throw new InvalidProviderPreferences(result.error);
          const parsed = workspaceDefaults.schema.safeParse(result.values);
          if (!parsed.success) throw new InvalidProviderPreferences(parsed.error.message);
          return { revision: result.revision, values: parsed.data };
        },
        write: async (values, revision) => {
          const result = await write({ values: { providers: values.providers }, revision });
          return result.status === 'saved' ? { ...result, values: workspaceDefaults.schema.parse(result.values) } : result;
        },
      });
      stores.set(hostId, store);
    }
    return store;
  }, [hostId]);
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  useEffect(() => { void store.refresh(); }, [store]);
  return { ...state, status: state.invalid ? 'invalid' : state.refreshing ? 'loading' : state.ready ? 'ready' : state.error ? 'error' : 'loading',
    saveError: Boolean(state.error), reload: store.retry, setProvider: store.set };
}
