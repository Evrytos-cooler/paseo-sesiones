export interface ProjectInfo {
  serverId: string;
  projectId: string;
  projectKey?: string;
  projectDisplayName: string;
  projectCustomName?: string | null;
  projectRootPath: string;
}
export interface WorkspaceInfo {
  serverId: string;
  id: string;
  projectId: string;
  name: string;
  title?: string | null;
  projectDisplayName: string;
  projectRootPath: string;
  workspaceDirectory?: string;
  internal?: boolean;
  archivingAt?: string | null;
}
interface SessionInfo {
  serverId: string;
  id: string;
  workspaceId: string | null;
  title: string | null;
  archivedAt: string | null;
  projectKey?: string | null;
  projectName?: string | null;
  cwd?: string;
  workspaceName?: string | null;
}
export const identity = (serverId: string, id: string) =>
  JSON.stringify([serverId, id]);
export function buildHierarchy<S extends SessionInfo>(
  projects: readonly ProjectInfo[],
  workspaces: readonly WorkspaceInfo[],
  sessions: readonly S[],
  scope?:
    | { serverId: string; workspaceId: string }
    | { serverId: string; projectId: string },
  query = "",
) {
  const pmap = new Map(
    projects.map((p) => [
      identity(p.serverId, p.projectId),
      {
        ...p,
        key: identity(p.serverId, p.projectId),
        available: true,
        workspaces: [] as (WorkspaceInfo & {
          key: string;
          available: boolean;
          sessions: S[];
          archived: S[];
        })[],
      },
    ]),
  );
  const wmap = new Map<
    string,
    WorkspaceInfo & {
      key: string;
      available: boolean;
      sessions: S[];
      archived: S[];
    }
  >();
  const addWorkspace = (w: WorkspaceInfo, available: boolean) => {
    const pk = identity(w.serverId, w.projectId);
    let p = pmap.get(pk);
    if (!p) {
      p = {
        serverId: w.serverId,
        projectId: w.projectId,
        projectDisplayName: w.projectDisplayName,
        projectRootPath: w.projectRootPath,
        key: pk,
        available: false,
        workspaces: [],
      };
      pmap.set(pk, p);
    }
    const node = {
      ...w,
      key: identity(w.serverId, w.id),
      available,
      sessions: [] as S[],
      archived: [] as S[],
    };
    p.workspaces.push(node);
    wmap.set(node.key, node);
    return node;
  };
  for (const w of workspaces)
    if (!w.internal && !w.archivingAt) addWorkspace(w, true);
  for (const s of sessions) {
    if (
      scope &&
      (s.serverId !== scope.serverId ||
        ("workspaceId" in scope && s.workspaceId !== scope.workspaceId))
    )
      continue;
    const project =
      (s.projectKey
        ? projects.find(
            (p) =>
              p.serverId === s.serverId &&
              (p.projectId === s.projectKey || p.projectKey === s.projectKey),
          )
        : undefined) ||
      (s.cwd
        ? projects.find(
            (p) => p.serverId === s.serverId && p.projectRootPath === s.cwd,
          )
        : undefined);
    const wid =
      s.workspaceId ||
      `unassigned:${project?.projectId || s.projectKey || s.cwd || s.id}`;
    let w = wmap.get(identity(s.serverId, wid));
    if (!w) {
      const p = project;
      w = addWorkspace(
        {
          serverId: s.serverId,
          id: wid,
          projectId: p?.projectId || s.projectKey || "unknown",
          name: s.workspaceName || "Unavailable workspace",
          projectDisplayName:
            p?.projectDisplayName || s.projectName || "Unknown project",
          projectRootPath: p?.projectRootPath || s.cwd || "",
        },
        false,
      );
    }
    (s.archivedAt ? w.archived : w.sessions).push(s);
  }
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matches = (text: string) =>
    words.every((word) => text.toLowerCase().includes(word));
  return [...pmap.values()]
    .filter(
      (p) =>
        !scope ||
        !("projectId" in scope) ||
        (p.serverId === scope.serverId && p.projectId === scope.projectId),
    )
    .map((p) => ({
      ...p,
      workspaces: p.workspaces
        .filter(
          (w) =>
            !scope ||
            "projectId" in scope ||
            (w.serverId === scope.serverId && w.id === scope.workspaceId),
        )
        .map((w) => {
          const parent = [
            p.projectCustomName || p.projectDisplayName,
            w.title || w.name,
          ].join(" ");
          return {
            ...w,
            sessions: w.sessions.filter((s) =>
              matches(`${parent} ${s.title || s.id}`),
            ),
            archived: w.archived.filter((s) =>
              matches(`${parent} ${s.title || s.id}`),
            ),
            match: matches(parent),
          };
        })
        .filter(
          (w) =>
            !words.length || w.match || w.sessions.length || w.archived.length,
        ),
    }))
    .filter(
      (p) =>
        ((!scope || "projectId" in scope) && !words.length) ||
        p.workspaces.length ||
        ((!scope || "projectId" in scope) &&
          matches(p.projectCustomName || p.projectDisplayName)),
    )
;
}
export async function listAllPages<T>(
  list: (cursor?: string) => Promise<{
    entries: T[];
    pageInfo: { hasMore: boolean; nextCursor?: string | null };
  }>,
): Promise<T[]> {
  const entries: T[] = [];
  const seen = new Set<string>();
  let cursor: string | undefined;
  do {
    const result = await list(cursor);
    entries.push(...result.entries);
    if (!result.pageInfo.hasMore) break;
    const next = result.pageInfo.nextCursor;
    if (!next || seen.has(next)) throw new Error("Invalid pagination cursor.");
    seen.add(next);
    cursor = next;
  } while (cursor);
  return entries;
}
