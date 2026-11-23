// Client-side fallback for hosts the daemon cannot reach (remote servers).
// The pure engine lives in shared/archive-tree.ts so server and client never
// drift apart. For the owner host, sesiones.tsx enqueues a server-side job via
// the sesiones.archive-jobs RPCs instead; this wrapper only runs while the app
// is open, which is the documented remote-host limitation.
import {
  ARCHIVE_CONCURRENCY_PER_HOST,
  UnsafeArchiveTree,
  runArchiveTree,
  treeKey,
  type ArchiveTreeApi,
  type ArchiveTreeSignal,
  type ArchiveTreeSlots,
} from "../shared/archive-tree.ts";

export { UnsafeArchiveTree } from "../shared/archive-tree.ts";
export type { ArchiveTreeApi } from "../shared/archive-tree.ts";

interface ArchiveJob {
  promise: Promise<void>;
  cancel(): void;
}

class ClientAbortController {
  private aborted = false;
  private readonly waiters = new Set<() => void>();
  readonly signal: ArchiveTreeSignal;
  constructor() {
    const self = this;
    this.signal = {
      get aborted() { return self.aborted; },
      throwIfAborted() {
        if (self.aborted) throw new UnsafeArchiveTree("插件已停止，归档重试已停止。");
      },
    };
  }
  cancel(): void {
    if (this.aborted) return;
    this.aborted = true;
    for (const wake of this.waiters) wake();
    this.waiters.clear();
  }
  /** Rejects immediately on cancel instead of waiting out the backoff. */
  sleep(ms: number): Promise<void> {
    if (this.aborted) return Promise.reject(new UnsafeArchiveTree("插件已停止，归档重试已停止。"));
    return new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiters.delete(wake);
        this.aborted ? reject(new UnsafeArchiveTree("插件已停止，归档重试已停止。")) : resolve();
      }, ms);
      const wake = () => {
        clearTimeout(timer);
        reject(new UnsafeArchiveTree("插件已停止，归档重试已停止。"));
      };
      this.waiters.add(wake);
    });
  }
}

class ClientSlotPool implements ArchiveTreeSlots {
  private active = new Map<string, number>();
  private waiters = new Map<string, Array<() => void>>();
  private readonly inflight = new Map<string, Promise<unknown>>();

  async run<T>(host: string, work: () => Promise<T>): Promise<T> {
    await this.acquire(host);
    try {
      return await work();
    } finally {
      this.release(host);
    }
  }

  // Dedupe only collapses identical in-flight requests; run() owns the slot,
  // otherwise four children would deadlock acquiring a slot twice each.
  dedupe<T>(host: string, id: string, work: () => Promise<T>): Promise<T> {
    const key = treeKey(host, id);
    const existing = this.inflight.get(key) as Promise<T> | undefined;
    if (existing) return existing;
    const current = Promise.resolve()
      .then(work)
      .finally(() => {
        if (this.inflight.get(key) === current) this.inflight.delete(key);
      });
    this.inflight.set(key, current);
    return current;
  }

  private async acquire(host: string): Promise<void> {
    while ((this.active.get(host) ?? 0) >= ARCHIVE_CONCURRENCY_PER_HOST) {
      await new Promise<void>((resolve) => {
        const queue = this.waiters.get(host) || [];
        queue.push(resolve);
        this.waiters.set(host, queue);
      });
    }
    this.active.set(host, (this.active.get(host) ?? 0) + 1);
  }

  private release(host: string): void {
    const count = (this.active.get(host) ?? 1) - 1;
    if (count <= 0) this.active.delete(host);
    else this.active.set(host, count);
    this.waiters.get(host)?.shift()?.();
  }
}

// Survives panel unmounts and HMR within one app session; shared maps only dedupe targets.
const slot = Symbol.for("paseo.sesiones.archive-tree-jobs.v3");
const runtime = globalThis as typeof globalThis & {
  [slot]?: { families: Map<string, ArchiveJob>; slots: ClientSlotPool };
};
const state = runtime[slot] ?? (runtime[slot] = { families: new Map(), slots: new ClientSlotPool() });
const ownedJobs = new Set<ArchiveJob>();

export function stopArchiveRetries(): void {
  for (const job of ownedJobs) job.cancel();
}

/** Cancels one in-app whole-tree archive (remote-host fallback undo). */
export function cancelArchiveTree(host: string, rootId: string): void {
  const job = state.families.get(treeKey(host, rootId));
  job?.cancel();
}

/**
 * In-app whole-tree archive (remote-host fallback). Continues across panel
 * unmounts; SDK handles are re-acquired through `source` after every reconnect.
 */
export function archiveSessionTree(
  host: string,
  rootId: string,
  source: ArchiveTreeApi | (() => ArchiveTreeApi),
): Promise<void> {
  const key = treeKey(host, rootId);
  const existing = state.families.get(key);
  if (existing) return existing.promise;

  const controller = new ClientAbortController();
  const job: ArchiveJob = {
    promise: Promise.resolve(),
    cancel() {
      controller.cancel();
    },
  };
  const work = runArchiveTree({
    host,
    rootId,
    apiFactory: () => (typeof source === "function" ? source() : source),
    signal: controller.signal,
    slots: state.slots,
    sleep: (ms) => controller.sleep(ms),
  }).finally(() => {
    ownedJobs.delete(job);
    if (state.families.get(key) === job) state.families.delete(key);
  });
  job.promise = work;
  ownedJobs.add(job);
  state.families.set(key, job);
  return work;
}
