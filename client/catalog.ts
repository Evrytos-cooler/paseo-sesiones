import { getPaseoClient } from "@getpaseo/plugin/client";
import { useEffect, useState } from "react";
import {
  listAllPages,
  type ProjectInfo,
  type WorkspaceInfo,
} from "./hierarchy";
export interface Catalog {
  projects: ProjectInfo[];
  workspaces: WorkspaceInfo[];
  error: string | null;
  loaded: boolean;
}
const EMPTY: Catalog = {
  projects: [],
  workspaces: [],
  error: null,
  loaded: false,
};
export function useCatalog(
  serverId: string,
  active: boolean,
  refresh: number,
): Catalog {
  const [catalog, setCatalog] = useState(EMPTY);
  useEffect(() => {
    if (!active) return;
    const client = getPaseoClient(serverId);
    let alive = true,
      loading = false,
      again = false;
    let release: (() => void) | undefined;
    let owned: { release(): Promise<void> } | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const reload = async () => {
      if (!alive) return;
      if (loading) {
        again = true;
        return;
      }
      loading = true;
      do {
        again = false;
        try {
          const [projects, workspaces] = await Promise.all([
            client.projects.list(),
            listAllPages((cursor) =>
              client.workspaces.list({
                filter: { includeBackground: true },
                page: { limit: 200, ...(cursor ? { cursor } : {}) },
              }),
            ),
          ]);
          if (alive)
            setCatalog({
              projects: projects.projects.map((p) => ({ ...p, serverId })),
              workspaces: workspaces.map((w) => ({ ...w, serverId })),
              loaded: true,
              error: null,
            });
        } catch (e) {
          if (alive)
            setCatalog((old) => ({
              ...old,
              error: e instanceof Error ? e.message : String(e),
            }));
        }
      } while (alive && again);
      loading = false;
    };
    const schedule = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void reload(), 120);
    };
    const releaseProject = client.projects.subscribe(schedule);
    void client.workspaces
      .list({
        subscribe: {},
        filter: { includeBackground: true },
        page: { limit: 200 },
      })
      .then((result) => {
        if (!alive) {
          void result.subscription.release().catch(() => {});
          return;
        }
        owned = result.subscription;
        release = result.subscription.subscribe({
          snapshot: schedule,
          update: schedule,
        });
        void reload();
      })
      .catch((e) => {
        if (alive) setCatalog((old) => ({ ...old, error: String(e) }));
      });
    // Also refresh after reconnects or missed project-directory notifications.
    const interval = setInterval(() => void reload(), 30_000);
    return () => {
      alive = false;
      release?.();
      void owned?.release().catch(() => {});
      releaseProject();
      clearInterval(interval);
      if (timer) clearTimeout(timer);
    };
  }, [serverId, active, refresh]);
  return active ? catalog : EMPTY;
}
