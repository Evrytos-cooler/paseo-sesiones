// Pure archive-tree engine. No Node APIs, no Paseo SDK imports: both the daemon
// (server/archive-jobs.ts) and the client compatibility wrapper reuse this file.

export interface ArchiveTreeAgent {
  id: string;
  title?: string | null;
  archivedAt?: string | null;
  labels?: Readonly<Record<string, string>>;
  parentAgentId?: string | null;
}

export interface ArchiveTreePage {
  entries: readonly { agent: ArchiveTreeAgent }[];
  pageInfo: { hasMore: boolean; nextCursor?: string | null };
}

export interface ArchiveTreeApi {
  agents: {
    list(options: {
      includeBackground: boolean;
      filter: { includeArchived: boolean; includeBackground: boolean };
      page: { limit: number; cursor?: string };
    }): Promise<ArchiveTreePage>;
    ref(id: string): { archive(): Promise<unknown> };
  };
}

/** Raised for conditions that retrying cannot make safe (cycles, vanished target). */
export class UnsafeArchiveTree extends Error {}

/** Cooperative cancellation modelled on AbortSignal so the engine stays runtime-neutral. */
export interface ArchiveTreeSignal {
  readonly aborted: boolean;
  throwIfAborted(): void;
}

export interface ArchiveTreeSlots {
  /** Runs `work` while holding one of the host's archive slots (max 4 per host). */
  run<T>(host: string, work: () => Promise<T>): Promise<T>;
  /** Deduplicates identical in-flight archive requests across every tree on the host. */
  dedupe<T>(host: string, id: string, work: () => Promise<T>): Promise<T>;
}

export interface RunArchiveTreeOptions {
  host: string;
  rootId: string;
  /** Re-acquired on every pass so a reconnected client replaces a dead handle. */
  apiFactory: () => ArchiveTreeApi;
  signal: ArchiveTreeSignal;
  slots: ArchiveTreeSlots;
  /** Reports every member id discovered so far (root included), deduped. */
  onMembers?: (memberIds: readonly string[]) => void;
  /** Scheduler hook so tests can drive backoff timers deterministically. */
  sleep?: (ms: number, signal: ArchiveTreeSignal) => Promise<void>;
  now?: () => number;
}

export const ARCHIVE_CONCURRENCY_PER_HOST = 4;
const MAX_BACKOFF_MS = 30_000;

export const treeKey = (host: string, id: string): string => `${host}\u0000${id}`;

const defaultSleep = (ms: number, signal: ArchiveTreeSignal): Promise<void> =>
  new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      if (signal.aborted) reject(new UnsafeArchiveTree("插件已停止，归档重试已停止。"));
      else resolve();
    }, ms);
    timer.unref?.();
  });

/** Reads the full agent directory, following pagination cursors defensively. */
export async function readDirectory(api: ArchiveTreeApi, signal: ArchiveTreeSignal): Promise<ArchiveTreeAgent[]> {
  const all = new Map<string, ArchiveTreeAgent>();
  const seen = new Set<string>();
  let cursor: string | undefined;
  do {
    signal.throwIfAborted();
    const page = await api.agents.list({
      includeBackground: true,
      filter: { includeArchived: true, includeBackground: true },
      page: { limit: 200, ...(cursor ? { cursor } : {}) },
    });
    for (const { agent } of page.entries) all.set(agent.id, agent);
    if (!page.pageInfo.hasMore) return [...all.values()];
    const next = page.pageInfo.nextCursor;
    if (!next || seen.has(next)) throw new Error("无法完整读取子 Agent 列表，目标会话尚未归档。");
    seen.add(next);
    cursor = next;
  } while (true);
}

interface RankedAgent {
  agent: ArchiveTreeAgent;
  depth: number;
}

/**
 * Returns every descendant ordered deepest-first, with depth attached. Throws
 * UnsafeArchiveTree on cyclic parentage so callers never archive into a broken tree.
 */
export function rankDescendants(rootId: string, agents: readonly ArchiveTreeAgent[]): RankedAgent[] {
  const children = new Map<string, ArchiveTreeAgent[]>();
  for (const agent of agents) {
    const parent = agent.labels !== undefined ? agent.labels["paseo.parent-agent-id"]?.trim() : agent.parentAgentId;
    if (parent) {
      const list = children.get(parent) || [];
      list.push(agent);
      children.set(parent, list);
    }
  }
  const visited = new Set([rootId]);
  const queue: { id: string; depth: number }[] = [{ id: rootId, depth: 0 }];
  const result: RankedAgent[] = [];
  for (let i = 0; i < queue.length; i++) {
    for (const child of children.get(queue[i].id) || []) {
      if (visited.has(child.id)) throw new UnsafeArchiveTree("子 Agent 父子关系异常，目标会话尚未归档。");
      visited.add(child.id);
      const depth = queue[i].depth + 1;
      queue.push({ id: child.id, depth });
      result.push({ agent: child, depth });
    }
  }
  return result.sort((a, b) => b.depth - a.depth || a.agent.id.localeCompare(b.agent.id));
}

/** Depth layers deepest-first; siblings inside a layer share no parent-child order. */
export function depthLayers(ranked: readonly RankedAgent[]): ArchiveTreeAgent[][] {
  const layers = new Map<number, ArchiveTreeAgent[]>();
  for (const item of ranked) {
    const layer = layers.get(item.depth) || [];
    layer.push(item.agent);
    layers.set(item.depth, layer);
  }
  return [...layers.keys()].sort((a, b) => b - a).map((depth) => layers.get(depth)!);
}

async function archiveLayer(
  host: string,
  members: readonly ArchiveTreeAgent[],
  api: ArchiveTreeApi,
  signal: ArchiveTreeSignal,
  slots: ArchiveTreeSlots,
): Promise<void> {
  // Members of one depth layer are independent: run them concurrently, bounded
  // by the per-host slot pool shared with every other tree on the same host.
  // allSettled (not Promise.all) so one failure never abandons siblings mid-flight:
  // the next pass must only start after every request in this layer has settled.
  const results = await Promise.allSettled(
    members.map((member) =>
      // dedupe only collapses identical in-flight requests; run owns the slot.
      slots.dedupe(host, member.id, () =>
        slots.run(host, async () => {
          signal.throwIfAborted();
          await api.agents.ref(member.id).archive();
        }),
      ),
    ),
  );
  const first = results.find((result): result is PromiseRejectedResult => result.status === "rejected");
  if (first) throw first.reason;
}

/**
 * Archives the whole tree below `rootId` and finally the root itself.
 *
 * Each pass re-reads the directory, archives depth layer by depth layer (deepest
 * first, up to 4 concurrent requests per host), then re-reads persisted state.
 * Any descendant that is still not archived — a child created mid-run, or an
 * archive whose acknowledgement was lost — forces another pass instead of a
 * duplicate request. Transient failures retry forever with capped backoff;
 * UnsafeArchiveTree and abort reject permanently.
 */
export async function runArchiveTree(options: RunArchiveTreeOptions): Promise<void> {
  const { host, rootId, apiFactory, signal, slots, onMembers } = options;
  const sleep = options.sleep ?? defaultSleep;
  const members = new Set<string>([rootId]);
  const reportMembers = () => onMembers?.([...members].sort());
  let failures = 0;

  while (true) {
    signal.throwIfAborted();
    try {
      const api = apiFactory();
      const initial = await readDirectory(api, signal);
      signal.throwIfAborted();
      if (!initial.some((agent) => agent.id === rootId)) {
        throw new UnsafeArchiveTree("目标会话已不可用，未执行归档。");
      }
      const ranked = rankDescendants(rootId, initial);
      for (const { agent } of ranked) members.add(agent.id);
      reportMembers();

      for (const layer of depthLayers(ranked)) {
        const pending = layer.filter((agent) => !agent.archivedAt);
        if (pending.length) await archiveLayer(host, pending, api, signal, slots);
        signal.throwIfAborted();
      }

      // Re-read persisted state: covers children created while archives ran and
      // lost acknowledgements, without ever sending a duplicate archive request.
      const latest = await readDirectory(api, signal);
      signal.throwIfAborted();
      if (rankDescendants(rootId, latest).some(({ agent }) => !agent.archivedAt)) {
        throw new Error("子 Agent 列表发生变化。");
      }
      const target = latest.find((agent) => agent.id === rootId);
      if (!target) throw new UnsafeArchiveTree("目标会话已不可用，未执行归档。");
      if (!target.archivedAt) {
        await slots.dedupe(host, rootId, () =>
          slots.run(host, async () => {
            signal.throwIfAborted();
            await api.agents.ref(rootId).archive();
          }),
        );
      }
      signal.throwIfAborted();
      return;
    } catch (error) {
      signal.throwIfAborted();
      if (error instanceof UnsafeArchiveTree) throw error;
      // No attempt limit: recover automatically after transient failures, capped at 30s.
      await sleep(Math.min(MAX_BACKOFF_MS, 1000 * 2 ** Math.min(failures++, 5)), signal);
    }
  }
}
