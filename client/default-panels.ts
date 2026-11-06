import type { PluginClientContext } from "@getpaseo/plugin/client";
import { createPanelSync, type PanelSyncResult } from "./panel-sync";

let activeSync: ReturnType<typeof createPanelSync> | null = null;

export function configureDefaultPanels(
  client: PluginClientContext,
): () => void {
  const sync = createPanelSync({
    list: (cursor) =>
      client.paseo.workspaces.list({
        filter: { includeBackground: true },
        page: { limit: 200, ...(cursor ? { cursor } : {}) },
      }),
    open: (workspaceId) =>
      client.openPanel("sesiones", { workspaceId, location: "explorer" }),
  });
  activeSync = sync;
  return () => {
    sync.dispose();
    if (activeSync === sync) activeSync = null;
  };
}

export function synchronizeDefaultPanels(
  workspaceId: string,
  isActive: () => boolean,
): Promise<PanelSyncResult> {
  if (!activeSync)
    return Promise.reject(new Error("Sessions panel setup is unavailable"));
  return activeSync.run(workspaceId, isActive);
}
