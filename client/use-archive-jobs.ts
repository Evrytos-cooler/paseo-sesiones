import { getPaseoClient, useRpc } from '@getpaseo/plugin/client';
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { enqueueArchiveJob, archiveJobStatus, cancelArchiveJob } from '../shared/archive-jobs';
import { createArchiveDisplay, type ArchiveDisplayJob, type ArchiveDisplaySession } from './archive-display';
import { archiveSessionTree, cancelArchiveTree } from './archive-session-tree';
export const sessionArchives = createArchiveDisplay();
let mutationEpoch = 0;
const polling = new Map<string, { users: number; stop?: () => void }>();
export function stopArchivePolling() { polling.forEach(entry => entry.stop?.()); polling.clear(); }
export function useArchiveJobs(ownerId: string, sessions: readonly ArchiveDisplaySession[]) {
  const enqueue = useRpc(enqueueArchiveJob), status = useRpc(archiveJobStatus), cancel = useRpc(cancelArchiveJob);
  const entry = useMemo(() => {
    let entry = polling.get(ownerId);
    if (!entry) { entry = { users: 0 }; polling.set(ownerId, entry); }
    return entry;
  }, [ownerId]);
  const state = useSyncExternalStore(sessionArchives.subscribe, sessionArchives.getSnapshot, sessionArchives.getSnapshot);
  useEffect(() => { sessionArchives.reconcile(sessions); }, [sessions]);
  useEffect(() => {
    entry.users++;
    if (entry.users === 1) {
      let alive = true, timer: ReturnType<typeof setTimeout> | undefined;
      const poll = async () => {
        const epoch = mutationEpoch;
        try { const result = await status({}); if (alive && epoch === mutationEpoch) sessionArchives.receive(result.jobs); }
        catch (error) { if (alive) sessionArchives.report(error instanceof Error ? error.message : String(error)); }
        if (alive) {
          const active = sessionArchives.getSnapshot().jobs.some(job => job.serverId === ownerId && (job.status === 'queued' || job.status === 'running'));
          timer = setTimeout(() => void poll(), active ? 1000 : 5000);
        }
      };
      void poll(); entry.stop = () => { alive = false; if (timer) clearTimeout(timer); };
    }
    return () => { if (--entry.users === 0) { entry.stop?.(); entry.stop = undefined; } };
  }, [entry, ownerId]);
  return {
    ...state,
    stage: (root: ArchiveDisplaySession) => {
      mutationEpoch++;
      return sessionArchives.stage(root, sessions, async () => {
      if (root.serverId === ownerId) {
        const result = await enqueue({ serverId: root.serverId, agentId: root.id });
        if (!result.ok) throw Error(result.error);
        return result.job;
      }
      // Remote hosts keep the compatibility engine; no plugin RPC is sent to the wrong daemon.
      const job: ArchiveDisplayJob = { id: `remote:${root.serverId}:${root.id}`, serverId: root.serverId, rootId: root.id, memberIds: [root.id], status: 'running' };
      void archiveSessionTree(root.serverId, root.id, () => getPaseoClient(root.serverId)).then(
        () => sessionArchives.receive([{ ...job, status: 'completed' }]),
        error => sessionArchives.receive([{ ...job, status: 'failed', error: error instanceof Error ? error.message : String(error) }]),
      );
      return job;
      });
    },
    clearFailure: sessionArchives.clearFailure,
    undo(job: ArchiveDisplayJob, restore: (session: ArchiveDisplaySession) => Promise<void>) {
      if (job.serverId === ownerId) {
        void cancel({ serverId: job.serverId, agentId: job.rootId }).catch(() => undefined);
      } else {
        cancelArchiveTree(job.serverId, job.rootId);
      }
      // Restore members the background job already archived before cancellation.
      const memberIds = new Set(job.memberIds);
      void Promise.all([...memberIds].map(async (id) => {
        const session = sessions.find(entry => entry.serverId === job.serverId && entry.id === id);
        if (!session?.archivedAt) return;
        try { await restore(session); } catch (error) { console.error('[sesiones] archive undo restore failed', id, error); }
      }));
      // Drop the optimistic job now: any completed members were restored above.
      sessionArchives.discard(job.serverId, job.rootId);
    },
  };
}
