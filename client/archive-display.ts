export interface ArchiveDisplayJob { id: string; serverId: string; rootId: string; memberIds: string[]; status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled'; error?: string }
export interface ArchiveDisplaySession { id: string; serverId: string; parentAgentId?: string | null; archivedAt?: string | null }
const key = (host: string, id: string) => `${host}:${id}`;
/** Newest first; rows without a timestamp sort after dated rows without reordering input. */
export function sortArchivedSessions<T extends { archivedAt?: string | null }>(sessions: readonly T[]): T[] {
  return [...sessions].sort((a, b) => (b.archivedAt ?? "").localeCompare(a.archivedAt ?? ""));
}
export function familyIds(root: ArchiveDisplaySession, sessions: readonly ArchiveDisplaySession[]): string[] {
  const children = new Map<string, string[]>();
  for (const session of sessions) if (session.serverId === root.serverId && session.parentAgentId) {
    const siblings = children.get(session.parentAgentId) || []; siblings.push(session.id); children.set(session.parentAgentId, siblings);
  }
  const ids = [root.id], seen = new Set(ids);
  for (let i = 0; i < ids.length; i++) for (const child of children.get(ids[i]) || []) {
    if (seen.has(child)) throw Error('Invalid session parent cycle. No archive was queued.');
    seen.add(child); ids.push(child);
  }
  return ids;
}
export function createArchiveDisplay() {
  const jobs = new Map<string, ArchiveDisplayJob>(), listeners = new Set<() => void>(), dismissed = new Set<string>(), retired = new Set<string>();
  let sessions: readonly ArchiveDisplaySession[] = [];
  let state = { jobs: [] as ArchiveDisplayJob[], hidden: new Set<string>(), error: null as string | null };
  const publish = (error: string | null = state.error) => {
    const hidden = new Set<string>();
    for (const job of jobs.values()) {
      // Failed and cancelled jobs must not keep any row hidden: their rows are visible again.
      if (job.status === 'failed' || job.status === 'cancelled') continue;
      const family = sessions.find(session => session.id === job.rootId && session.serverId === job.serverId);
      let descendants: string[] = [];
      try { if (family) descendants = familyIds(family, sessions); } catch { /* The server rejects cycles; retain only the accepted IDs until its result arrives. */ }
      const members = new Set(job.status === 'completed' ? [job.rootId, ...descendants] : [...job.memberIds, ...descendants]);
      // Keep successful rows hidden until their live directory catches up to the server ACK.
      const active = new Set(sessions.filter(session => session.serverId === job.serverId && !session.archivedAt).map(session => session.id));
      if (job.status === 'completed' && (!family || family.archivedAt) && ![...members].some(id => active.has(id))) {
        retired.add(job.id); jobs.delete(key(job.serverId, job.rootId)); continue;
      }
      for (const id of members) if (active.has(id)) hidden.add(key(job.serverId, id));
      if (job.status !== 'completed') for (const id of members) hidden.add(key(job.serverId, id));
    }
    state = { jobs: [...jobs.values()], hidden, error }; listeners.forEach(listener => listener());
  };
  return {
    getSnapshot: () => state,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    reconcile(current: readonly ArchiveDisplaySession[]) { sessions = current; publish(); },
    receive(remote: readonly ArchiveDisplayJob[]) {
      for (const job of remote) {
        const identity = key(job.serverId, job.rootId);
        // Completed history from before this client opened must never hide a later restore.
        if (job.status === 'completed' && !jobs.has(identity)) { retired.add(job.id); continue; }
        if (!dismissed.has(job.id) && !retired.has(job.id)) jobs.set(identity, job);
      }
      publish(null);
    },
    report(error: string) { publish(error); },
    async stage(root: ArchiveDisplaySession, current: readonly ArchiveDisplaySession[], enqueue: () => Promise<ArchiveDisplayJob>) {
      const identity = key(root.serverId, root.id), old = jobs.get(identity);
      if (old && (old.status === 'queued' || old.status === 'running')) return old;
      sessions = current;
      const optimistic: ArchiveDisplayJob = { id: identity, serverId: root.serverId, rootId: root.id, memberIds: familyIds(root, current), status: 'queued' };
      jobs.set(identity, optimistic); publish(null);
      try { const job = await enqueue(); jobs.set(identity, job); publish(null); return job; }
      catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        jobs.set(identity, { ...optimistic, status: 'failed', error: message }); publish(message); throw error;
      }
    },
    clearFailure(serverId: string, rootId: string) { const identity = key(serverId, rootId), job = jobs.get(identity); if (job?.status === 'failed') { dismissed.add(job.id); jobs.delete(identity); } publish(null); },
    /** Removes an undone job from the active set so its members stay visible. */
    discard(serverId: string, rootId: string) {
      const identity = key(serverId, rootId), job = jobs.get(identity);
      if (job) { dismissed.add(job.id); jobs.delete(identity); }
      publish(null);
    },
  };
}
