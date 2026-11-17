/** Client-local selection shared by retained and newly mounted Workspace panels. */
export function createSessionSelection() {
  let selected: string | null = null;
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => selected,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    select: (serverId: string, agentId: string) => {
      const next = `${serverId}:${agentId}`;
      if (next === selected) return;
      selected = next;
      for (const listener of listeners) listener();
    },
  };
}

// Host installations evaluate separate bundles in the same client JS runtime.
// A plugin-owned versioned slot shares state across them and survives plugin reload.
const key = Symbol.for("paseo.sesiones.session-selection.v1");
const client = globalThis as typeof globalThis & {
  [key]?: ReturnType<typeof createSessionSelection>;
};
export const sessionSelection = client[key] ?? (client[key] = createSessionSelection());
