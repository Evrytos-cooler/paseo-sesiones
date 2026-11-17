import { getPaseoClient } from '@getpaseo/plugin/client';
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { listAllPages, type ProjectInfo, type WorkspaceInfo } from './hierarchy';
import { createSharedSource } from './shared-source';
import { createBootstrapDelivery } from './directory-bootstrap';
export interface Catalog { projects: ProjectInfo[]; workspaces: WorkspaceInfo[]; error: string | null; loaded: boolean }
const EMPTY: Catalog = { projects: [], workspaces: [], error: null, loaded: false };
const sources = new Map<string, { source: ReturnType<typeof createSharedSource<Catalog>>; refresh?: () => void }>();
export function stopCatalogSources() { sources.forEach(entry => entry.source.dispose()); sources.clear(); }
export function useCatalog(serverId: string, active: boolean, refresh: number): Catalog {
  const entry = useMemo(() => {
    let entry = sources.get(serverId);
    if (!entry) { entry = { source: createSharedSource(EMPTY) }; sources.set(serverId, entry); }
    return entry;
  }, [serverId]);
  const catalog = useSyncExternalStore(entry.source.subscribe, entry.source.getSnapshot, entry.source.getSnapshot);
  useEffect(() => {
    if (!active) return;
    return entry.source.retain(() => {
      let alive = true, loading = false, again = false;
      let release: (() => void) | undefined, owned: { release(): Promise<void> } | undefined;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const reload = async () => {
        if (!alive) return;
        if (loading) { again = true; return; }
        loading = true;
        do {
          again = false;
          try {
            const client = getPaseoClient(serverId);
            const [projects, workspaces] = await Promise.all([
              client.projects.list(),
              listAllPages(cursor => client.workspaces.list({ filter: { includeBackground: true }, page: { limit: 200, ...(cursor ? { cursor } : {}) } })),
            ]);
            if (alive) entry.source.update({ projects: projects.projects.map(p => ({ ...p, serverId })), workspaces: workspaces.map(w => ({ ...w, serverId })), loaded: true, error: null });
          } catch (e) {
            if (alive) { entry.source.update(old => ({ ...old, error: e instanceof Error ? e.message : String(e) })); schedule(1000); }
          }
        } while (alive && again);
        loading = false;
      };
      const schedule = (ms = 120) => { if (timer) clearTimeout(timer); timer = setTimeout(() => { timer = undefined; void reload(); }, ms); };
      entry.refresh = () => void reload();
      const client = getPaseoClient(serverId);
      const releaseProject = client.projects.subscribe(() => schedule());
      const connect = async () => {
        try {
          const result = await getPaseoClient(serverId).workspaces.list({ subscribe: {}, filter: { includeBackground: true }, page: { limit: 200 } });
          if (!alive) { void result.subscription.release().catch(() => {}); return; }
          owned = result.subscription;
          const bootstrap = createBootstrapDelivery(result, (_page, initial) => { if (!initial) schedule(); });
          release = result.subscription.subscribe({ snapshot: bootstrap.snapshot, update: () => schedule() });
          bootstrap.finish();
        } catch (error) { if (alive) { entry.source.update(old => ({ ...old, error: String(error) })); } }
      };
      void connect(); void reload(); // Metadata does not wait for the observation handshake.
      const interval = setInterval(() => void reload(), 30_000);
      return () => {
        alive = false; entry.refresh = undefined; release?.(); void owned?.release().catch(() => {}); releaseProject();
        clearInterval(interval); if (timer) clearTimeout(timer);
      };
    });
  }, [serverId, active, entry]);
  useEffect(() => { if (active && refresh > 0) entry.refresh?.(); }, [refresh, active, entry]);
  return catalog;
}
