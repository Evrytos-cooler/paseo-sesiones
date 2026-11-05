export interface WorkspaceSession {
  serverId: string;
  host: string;
  workspaceId: string | null;
  lugar: string | null;
  cwd: string;
  updatedAt: string;
}

export interface WorkspaceSessionGroup<T> {
  key: string;
  title: string;
  host: string;
  sessions: T[];
}

function activity(session: WorkspaceSession): number {
  const value = Date.parse(session.updatedAt);
  return Number.isNaN(value) ? 0 : value;
}

// Names are presentation only: separate workspaces may share both a name and a cwd.
export function groupWorkspaceSessions<T extends WorkspaceSession>(sessions: readonly T[]): WorkspaceSessionGroup<T>[] {
  const groups = new Map<string, WorkspaceSessionGroup<T>>();
  const named = new Set<string>();
  for (const session of [...sessions].sort((a, b) => activity(b) - activity(a))) {
    const identity = session.workspaceId ? ["workspace", session.workspaceId] : ["directory", session.cwd];
    const key = `workspace:${JSON.stringify([session.serverId, ...identity])}`;
    const name = session.lugar?.trim();
    let group = groups.get(key);
    if (!group) {
      const directory = session.cwd.split(/[\\/]/).filter(Boolean).at(-1);
      group = {
        key,
        title: name || directory || session.workspaceId || "Workspace",
        host: session.host,
        sessions: [],
      };
      groups.set(key, group);
    }
    if (name && !named.has(key)) {
      group.title = name;
      named.add(key);
    }
    group.sessions.push(session);
  }
  return [...groups.values()];
}
