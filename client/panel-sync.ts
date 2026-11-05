export interface PanelSyncResult {
  total: number;
  synced: number;
  failed: string[];
  cancelled?: boolean;
}

interface WorkspacePage {
  entries: readonly { id: string }[];
  pageInfo: { hasMore: boolean; nextCursor: string | null };
}

interface PanelSyncHost {
  list(cursor?: string): Promise<WorkspacePage>;
  open(workspaceId: string): void;
}

export function createPanelSync(host: PanelSyncHost) {
  const opened = new Set<string>();
  let pending: Promise<PanelSyncResult> | null = null;
  let disposed = false;
  let latestOrigin = "";
  let isActive = () => true;

  async function synchronize(): Promise<PanelSyncResult> {
    const ids = new Set<string>();
    const cursors = new Set<string>();
    let cursor: string | undefined;
    do {
      const page = await host.list(cursor);
      if (disposed) return { total: 0, synced: 0, failed: [], cancelled: true };
      for (const workspace of page.entries) ids.add(workspace.id);
      if (!page.pageInfo.hasMore) break;
      const next = page.pageInfo.nextCursor;
      if (!next || cursors.has(next)) throw new Error("Workspace pagination did not advance");
      cursors.add(next);
      cursor = next;
    } while (true);

    if (!isActive()) return { total: ids.size, synced: 0, failed: [], cancelled: true };
    const origin = latestOrigin;
    const missing = [...ids].filter(id => !opened.has(id));
    const failed: string[] = [];
    function open(id: string) {
      try {
        host.open(id);
        opened.add(id);
      } catch {
        failed.push(id);
      }
    }
    if (missing.length > 0) {
      for (const id of missing) if (id !== origin) open(id);
      // The public panel API navigates too. End where the user started.
      open(origin);
    }
    return { total: ids.size, synced: [...ids].filter(id => opened.has(id)).length, failed };
  }

  return {
    run(origin: string, active: () => boolean = () => true): Promise<PanelSyncResult> {
      if (disposed) return Promise.reject(new Error("Sessions plugin was unloaded"));
      latestOrigin = origin;
      isActive = active;
      if (!pending) pending = synchronize().finally(() => { pending = null; });
      return pending;
    },
    dispose() { disposed = true; },
  };
}
