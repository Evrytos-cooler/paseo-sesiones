import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

export const ARCHIVE_JOB_STATUSES = ["queued", "running", "completed", "failed", "cancelled"] as const;
export type ArchiveJobStatus = (typeof ARCHIVE_JOB_STATUSES)[number];

/**
 * Snapshot of one background archive job. `memberIds` always contains the root
 * and every descendant discovered so far (deduped, sorted); the frontend hides
 * the whole tree as soon as enqueue returns.
 */
export interface ArchiveJobState {
  id: string;
  serverId: string;
  rootId: string;
  memberIds: string[];
  status: ArchiveJobStatus;
  error?: string;
  createdAt: string;
  updatedAt: string;
}

export const archiveJobStateSchema = z.object({
  id: z.string().min(1),
  serverId: z.string().min(1),
  rootId: z.string().uuid(),
  memberIds: z.array(z.string().uuid()),
  status: z.enum(ARCHIVE_JOB_STATUSES),
  error: z.string().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

/**
 * Enqueue a whole-tree archive. Re-enqueuing the same (serverId, rootId) while
 * a job is active coalesces onto the existing job; retrying a failed root starts
 * a fresh job. Only the daemon's own host is supported server-side: the client
 * falls back to its local engine for remote hosts.
 */
export const enqueueArchiveJob = defineRpc({
  name: "sesiones.archive-jobs.enqueue",
  input: z.object({ serverId: z.string().min(1), agentId: z.string().uuid() }),
  output: z.union([
    z.object({ ok: z.literal(true), job: archiveJobStateSchema }),
    z.object({ ok: z.literal(false), error: z.string() }),
  ]),
});

/** Read job snapshots. No filter returns every known job; ids selects specific ones. */
export const archiveJobStatus = defineRpc({
  name: "sesiones.archive-jobs.status",
  input: z.object({ ids: z.array(z.string().min(1)).max(200).optional() }),
  output: z.object({ jobs: z.array(archiveJobStateSchema) }),
});

/** Cancel one queued or running whole-tree archive. Completed archives are untouched. */
export const cancelArchiveJob = defineRpc({
  name: "sesiones.archive-jobs.cancel",
  input: z.object({ serverId: z.string().min(1), agentId: z.string().uuid() }),
  output: z.union([
    z.object({ ok: z.literal(true), job: archiveJobStateSchema }),
    z.object({ ok: z.literal(false), error: z.string() }),
  ]),
});
