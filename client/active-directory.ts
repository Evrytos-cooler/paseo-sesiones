export interface ActiveDirectoryAgent {
  id: string;
  internal?: boolean;
  archivedAt?: string | null;
}

export interface ActiveDirectoryEntry<A extends ActiveDirectoryAgent, P> {
  agent: A;
  project?: P;
}

export type ActiveDirectoryUpdate<A extends ActiveDirectoryAgent, P> =
  | { kind: "upsert"; agent: A; project?: P }
  | { kind: "remove"; agentId: string };

interface SnapshotWave {
  gen: number;
  seen: Set<string>;
  liveUpserted: Set<string>;
  liveRemoved: Set<string>;
}

/**
 * Reconciles multi-page active-session snapshots with live agent_update events.
 * Prunes sessions that were archived or deleted while disconnected (or whose
 * remove event was missed) only after all pages of the latest snapshot arrive,
 * without flickering out later pages or racing with live updates mid-pagination.
 */
export function createActiveDirectoryController<A extends ActiveDirectoryAgent, P, S>(
  mapSession: (agent: A, project: P | undefined, previous: S | undefined) => S,
) {
  let map = new Map<string, S>();
  let generation = 0;
  let wave: SnapshotWave | null = null;

  const applyPageEntries = (
    targetWave: SnapshotWave,
    entries: readonly ActiveDirectoryEntry<A, P>[],
  ): { map: Map<string, S>; removedIds: string[] } => {
    const next = new Map(map);
    const removedIds: string[] = [];
    for (const { agent, project } of entries) {
      if (agent.internal || agent.archivedAt) {
        targetWave.seen.delete(agent.id);
        if (next.delete(agent.id)) removedIds.push(agent.id);
        continue;
      }
      if (targetWave.liveRemoved.has(agent.id)) continue;
      targetWave.seen.add(agent.id);
      next.set(agent.id, mapSession(agent, project, next.get(agent.id)));
    }
    map = next;
    return { map, removedIds };
  };

  return {
    getMap: () => map,

    beginSnapshot(entries: readonly ActiveDirectoryEntry<A, P>[]) {
      const gen = ++generation;
      const current: SnapshotWave = {
        gen,
        seen: new Set(),
        liveUpserted: new Set(),
        liveRemoved: new Set(),
      };
      wave = current;
      const result = applyPageEntries(current, entries);
      return { gen, ...result };
    },

    mergePage(gen: number, entries: readonly ActiveDirectoryEntry<A, P>[]) {
      if (!wave || wave.gen !== gen) return { map, removedIds: [] as string[] };
      return applyPageEntries(wave, entries);
    },

    finishSnapshot(gen: number) {
      if (!wave || wave.gen !== gen) return { map, prunedIds: [] as string[] };
      const current = wave;
      wave = null;
      const prunedIds: string[] = [];
      let next: Map<string, S> | null = null;
      for (const id of map.keys()) {
        if (!current.seen.has(id) && !current.liveUpserted.has(id)) {
          if (!next) next = new Map(map);
          next.delete(id);
          prunedIds.push(id);
        }
      }
      if (next) map = next;
      return { map, prunedIds };
    },

    abortSnapshot(gen: number) {
      if (wave && wave.gen === gen) wave = null;
    },

    applyUpdate(update: ActiveDirectoryUpdate<A, P>) {
      if (update.kind === "remove") {
        if (wave) {
          wave.liveUpserted.delete(update.agentId);
          wave.liveRemoved.add(update.agentId);
        }
        if (!map.has(update.agentId)) return { map, removedId: update.agentId };
        const next = new Map(map);
        next.delete(update.agentId);
        map = next;
        return { map, removedId: update.agentId };
      }

      const { agent, project } = update;
      if (agent.internal || agent.archivedAt) {
        if (wave) {
          wave.liveUpserted.delete(agent.id);
          wave.liveRemoved.add(agent.id);
        }
        if (map.has(agent.id)) {
          const next = new Map(map);
          next.delete(agent.id);
          map = next;
        }
        return { map, removedId: agent.id };
      }

      if (wave) {
        wave.liveRemoved.delete(agent.id);
        wave.liveUpserted.add(agent.id);
      }
      const next = new Map(map);
      next.set(agent.id, mapSession(agent, project, next.get(agent.id)));
      map = next;
      return { map, removedId: null as string | null };
    },
  };
}

/**
 * Returns true when at least one cached active session still references a
 * workspace that has disappeared from the host's active workspace catalog
 * (for example, a scheduled run workspace archived via archiveOnFinish).
 */
export function hasMissingWorkspaceSession(
  sessions: Iterable<{ workspaceId: string | null }>,
  activeWorkspaceIds: ReadonlySet<string>,
): boolean {
  for (const session of sessions) {
    if (session.workspaceId && !activeWorkspaceIds.has(session.workspaceId)) {
      return true;
    }
  }
  return false;
}
