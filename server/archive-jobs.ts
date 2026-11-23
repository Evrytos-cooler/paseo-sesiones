import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import type { PluginHandlerContext, PluginServerContext } from "@getpaseo/plugin/server";
import type { RpcInput } from "@getpaseo/plugin";
import {
  ARCHIVE_CONCURRENCY_PER_HOST,
  UnsafeArchiveTree,
  runArchiveTree,
  treeKey,
  type ArchiveTreeApi,
  type ArchiveTreeSignal,
  type ArchiveTreeSlots,
} from "../shared/archive-tree.ts";
import {
  archiveJobStateSchema,
  archiveJobStatus,
  cancelArchiveJob,
  enqueueArchiveJob,
  type ArchiveJobState,
} from "../shared/archive-jobs.ts";

const PASEO_HOME = process.env.PASEO_HOME || join(homedir(), ".paseo");
const QUEUE_DIR = join(PASEO_HOME, "sesiones");
const QUEUE_FILE = join(QUEUE_DIR, "archive-jobs.json");
const SERVER_ID_FILE = join(PASEO_HOME, "server-id");
const QUEUE_VERSION = 1;

interface PersistedQueue {
  version: number;
  jobs: ArchiveJobState[];
}

interface StoredJob extends ArchiveJobState {
  controller?: AbortControllerLike;
}

interface AbortControllerLike {
  signal: ArchiveTreeSignal;
  abort(): void;
}

class TreeAbortController implements AbortControllerLike {
  private aborted = false;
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
  abort(): void {
    this.aborted = true;
  }
}

/** Simple per-host semaphore; the same pool bounds every tree on the host. */
class HostSlotPool implements ArchiveTreeSlots {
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

  /**
   * One in-flight archive request per (host, agent); concurrent trees share it.
   * Dedupe only collapses requests — slot acquisition stays inside `run`, so a
   * deduped wait never consumes or double-acquires a host slot.
   */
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
    const next = this.waiters.get(host)?.shift();
    if (next) next();
  }
}

export interface ArchiveJobQueueOptions {
  /** Overrides PASEO_HOME resolution (tests). */
  homeDir?: string;
  now?: () => number;
  sleep?: (ms: number, signal: ArchiveTreeSignal) => Promise<void>;
  randomId?: () => string;
}

/**
 * Persistent, daemon-side archive queue.
 *
 * The plugin subprocess owns one Paseo API for its whole lifetime (the runtime
 * creates it at initialize with reconnect enabled and disposes it only at
 * shutdown), so background jobs can safely retain it across RPC requests and
 * keep running while every Paseo app is closed. State is persisted atomically
 * to $PASEO_HOME/sesiones/archive-jobs.json; on process restart, queued/running
 * jobs resume automatically on the first enqueue or status call.
 */
export class ArchiveJobQueue {
  private readonly homeDir: string;
  private readonly queueFile: string;
  private readonly serverIdFile: string;
  private readonly jobs = new Map<string, StoredJob>();
  private readonly slots = new HostSlotPool();
  private readonly now: () => number;
  private readonly sleep?: (ms: number, signal: ArchiveTreeSignal) => Promise<void>;
  private readonly randomId: () => string;
  private paseo: ArchiveTreeApi | null = null;
  private ownerId: string | null = null;
  private writeChain: Promise<void> = Promise.resolve();
  /** In-flight durable enqueues per root, so a racing second enqueue waits on the same ACK. */
  private readonly enqueueing = new Map<string, Promise<{ ok: true; job: ArchiveJobState } | { ok: false; error: string }>>();
  private loaded = false;
  private stopping = false;

  constructor(options: ArchiveJobQueueOptions = {}) {
    this.homeDir = options.homeDir ?? PASEO_HOME;
    this.queueFile = join(this.homeDir, "sesiones", "archive-jobs.json");
    this.serverIdFile = join(this.homeDir, "server-id");
    this.now = options.now ?? (() => Date.now());
    this.sleep = options.sleep;
    this.randomId = options.randomId ?? defaultRandomId;
  }

  /** Binds the long-lived daemon SDK handle and recovers any persisted jobs. */
  start(paseo: ArchiveTreeApi): void {
    this.paseo = paseo;
    this.load();
  }

  /** Plugin cleanup: abort in-flight work, park jobs as queued for next start. */
  async stop(): Promise<void> {
    this.stopping = true;
    for (const job of this.jobs.values()) {
      if (job.status === "queued" || job.status === "running") {
        job.controller?.abort();
        job.status = "queued";
        job.error = undefined;
        job.updatedAt = new Date(this.now()).toISOString();
      }
    }
    await this.persist();
  }

  isOwnerServer(serverId: string): boolean {
    if (this.ownerId === null) {
      try {
        this.ownerId = existsSync(this.serverIdFile) ? readFileSync(this.serverIdFile, "utf8").trim() : "";
      } catch {
        this.ownerId = "";
      }
    }
    return this.ownerId !== "" && this.ownerId === serverId;
  }

  async enqueue(
    input: RpcInput<typeof enqueueArchiveJob>,
  ): Promise<{ ok: true; job: ArchiveJobState } | { ok: false; error: string }> {
    this.load();
    if (!this.paseo) return { ok: false, error: "归档服务尚未就绪，请稍后重试。" };
    if (!this.isOwnerServer(input.serverId)) {
      // Remote hosts are unreachable from this daemon's SDK handle; the client
      // runs its in-app engine fallback instead.
      return { ok: false, error: "REMOTE_HOST_UNSUPPORTED" };
    }
    const key = treeKey(input.serverId, input.agentId);
    // A concurrent enqueue for the same root must share the first ACK: otherwise
    // it could return while the first durability write is still failing/rolling back.
    const pending = this.enqueueing.get(key);
    if (pending) return pending;
    const existing = [...this.jobs.values()].find(
      (job) => job.serverId === input.serverId && job.rootId === input.agentId,
    );
    if (existing && (existing.status === "queued" || existing.status === "running")) {
      return { ok: true, job: this.snapshot(existing) };
    }
    if (existing) this.jobs.delete(existing.id);

    const work = this.enqueueDurable(input);
    this.enqueueing.set(key, work);
    try {
      return await work;
    } finally {
      if (this.enqueueing.get(key) === work) this.enqueueing.delete(key);
    }
  }

  private async enqueueDurable(
    input: RpcInput<typeof enqueueArchiveJob>,
  ): Promise<{ ok: true; job: ArchiveJobState } | { ok: false; error: string }> {
    const timestamp = new Date(this.now()).toISOString();
    const job: StoredJob = {
      id: this.randomId(),
      serverId: input.serverId,
      rootId: input.agentId,
      memberIds: [input.agentId],
      status: "queued",
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    this.jobs.set(job.id, job);
    // The ACK is only returned after the queue is durably on disk: a crash right
    // after enqueue must not lose the job, and a failed write must not start work.
    try {
      await this.persist();
    } catch (error) {
      this.jobs.delete(job.id);
      throw error;
    }
    this.run(job);
    return { ok: true, job: this.snapshot(job) };
  }

  status(input: RpcInput<typeof archiveJobStatus>): { jobs: ArchiveJobState[] } {
    this.load();
    const wanted = input.ids ? new Set(input.ids) : null;
    const jobs = [...this.jobs.values()]
      .filter((job) => !wanted || wanted.has(job.id))
      .map((job) => this.snapshot(job));
    return { jobs };
  }

  async cancel(input: RpcInput<typeof cancelArchiveJob>): Promise<{ ok: true; job: ArchiveJobState } | { ok: false; error: string }> {
    this.load();
    if (!this.isOwnerServer(input.serverId)) return { ok: false, error: "REMOTE_HOST_UNSUPPORTED" };
    const job = [...this.jobs.values()].find(
      (entry) => entry.serverId === input.serverId && entry.rootId === input.agentId,
    );
    if (!job) return { ok: false, error: "No such archive job. Nothing to undo." };
    if (job.status === "queued" || job.status === "running") {
      job.controller?.abort();
      job.status = "cancelled";
      job.error = undefined;
      job.updatedAt = new Date(this.now()).toISOString();
      try {
        await this.persist();
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) };
      }
    }
    return { ok: true, job: this.snapshot(job) };
  }

  private run(job: StoredJob): void {
    const paseo = this.paseo;
    if (!paseo) return;
    const controller = new TreeAbortController();
    job.controller = controller;
    job.status = "running";
    job.updatedAt = new Date(this.now()).toISOString();
    void this.tryPersist();

    void runArchiveTree({
      host: job.serverId,
      rootId: job.rootId,
      apiFactory: () => {
        if (!this.paseo) throw new Error("归档服务尚未就绪，请稍后重试。");
        return this.paseo;
      },
      signal: controller.signal,
      slots: this.slots,
      sleep: this.sleep,
      now: this.now,
      onMembers: (memberIds) => {
        if (controller.signal.aborted) return;
        job.memberIds = [...memberIds];
        job.updatedAt = new Date(this.now()).toISOString();
        void this.tryPersist();
      },
    })
      .then(() => {
        if (controller.signal.aborted) return;
        job.status = "completed";
        job.error = undefined;
        job.updatedAt = new Date(this.now()).toISOString();
        void this.tryPersist();
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted || this.stopping) {
          // Parked for resume by stop(); do not surface as failure.
          if (this.jobs.get(job.id) === job && job.status === "running") {
            job.status = "queued";
            job.updatedAt = new Date(this.now()).toISOString();
            void this.tryPersist();
          }
          return;
        }
        job.status = "failed";
        job.error = error instanceof Error ? error.message : String(error);
        job.updatedAt = new Date(this.now()).toISOString();
        void this.tryPersist();
      })
      .finally(() => {
        job.controller = undefined;
      });
  }

  private snapshot(job: StoredJob): ArchiveJobState {
    const { controller: _controller, ...state } = job;
    return { ...state, memberIds: [...job.memberIds] };
  }

  private load(): void {
    if (this.loaded) return;
    this.loaded = true;
    let persisted: PersistedQueue | null = null;
    try {
      if (existsSync(this.queueFile)) {
        persisted = JSON.parse(readFileSync(this.queueFile, "utf8")) as PersistedQueue;
      }
    } catch (error) {
      console.error(`[sesiones] archive queue unreadable, starting empty: ${String(error)}`);
      return;
    }
    if (!persisted || persisted.version !== QUEUE_VERSION || !Array.isArray(persisted.jobs)) return;
    for (const raw of persisted.jobs) {
      // Never trust a hand-edited or partially-written file: reject bad rows wholesale.
      const parsed = archiveJobStateSchema.safeParse(raw);
      if (!parsed.success) {
        console.error(`[sesiones] dropping malformed archive job: ${parsed.error.message}`);
        continue;
      }
      const state = parsed.data;
      // Only the owner daemon's own jobs may resume here; a queue copied from
      // another host must not drive this daemon's SDK handle.
      if (!this.isOwnerServer(state.serverId)) {
        console.error(`[sesiones] dropping foreign archive job for ${state.serverId}`);
        continue;
      }
      const job: StoredJob = { ...state, memberIds: [...state.memberIds] };
      this.jobs.set(job.id, job);
      if ((job.status === "queued" || job.status === "running") && this.paseo) {
        this.run(job);
      }
    }
  }

  /**
   * Serialized atomic writes: tmp file in the same directory, then rename.
   * Throws on failure so enqueue cannot ACK a job that was not durably queued.
   */
  private persist(): Promise<void> {
    // Swallow the previous write's failure before chaining: a rejected link must
    // not poison every later write. Each call still rejects with its own error.
    const current = this.writeChain.catch(() => undefined).then(() => {
      const payload: PersistedQueue = {
        version: QUEUE_VERSION,
        jobs: [...this.jobs.values()].map((job) => this.snapshot(job)),
      };
      mkdirSync(dirname(this.queueFile), { recursive: true });
      const tmp = `${this.queueFile}.${process.pid}.tmp`;
      writeFileSync(tmp, JSON.stringify(payload));
      renameSync(tmp, this.queueFile);
    });
    this.writeChain = current;
    return current;
  }

  /** Best-effort persistence for mid-run state transitions; enqueue uses persist(). */
  private async tryPersist(): Promise<void> {
    try {
      await this.persist();
    } catch (error) {
      // The job itself stays correct in memory; the next transition retries the write.
      console.error(`[sesiones] archive queue persistence failed: ${String(error)}`);
    }
  }
}

function defaultRandomId(): string {
  return `job_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

let sharedQueue: ArchiveJobQueue | null = null;

/**
 * Registers the archive-job RPCs. The runtime hands the same long-lived
 * `context.paseo` to every handler, so the queue is bound once and keeps
 * running independent of the requesting app connection.
 */
export function registerArchiveJobs(server: PluginServerContext): () => Promise<void> {
  server.handle(enqueueArchiveJob, (input, context: PluginHandlerContext) => {
    const queue = ensureQueue(context);
    return queue.enqueue(input);
  });
  server.handle(archiveJobStatus, (input, context: PluginHandlerContext) => {
    const queue = ensureQueue(context);
    return queue.status(input);
  });
  server.handle(cancelArchiveJob, (input, context: PluginHandlerContext) => {
    const queue = ensureQueue(context);
    return queue.cancel(input);
  });
  return async () => {
    await sharedQueue?.stop();
    sharedQueue = null;
  };
}

function ensureQueue(context: PluginHandlerContext): ArchiveJobQueue {
  if (!sharedQueue) {
    sharedQueue = new ArchiveJobQueue();
    sharedQueue.start(context.paseo as ArchiveTreeApi);
  }
  return sharedQueue;
}
