interface TreeSession { clave: string; id: string; serverId: string; parentAgentId?: string | null }
/** One job for a selected ancestor covers its selected descendants too. */
export function archiveBatchRoots<T extends TreeSession>(selected: readonly T[], directory: readonly T[]) {
  const chosen = new Map(selected.map(session => [session.clave, session]));
  const all = new Map(directory.map(session => [session.clave, session]));
  const groups = new Map<string, { root: T; covered: string[] }>();
  for (const session of chosen.values()) {
    let root = session, current = session;
    const seen = new Set([session.clave]);
    while (current.parentAgentId) {
      const parentKey = `${current.serverId}:${current.parentAgentId}`;
      if (seen.has(parentKey)) { root = session; break; }
      seen.add(parentKey);
      const ancestor = chosen.get(parentKey); if (ancestor) root = ancestor;
      const parent = all.get(parentKey); if (!parent) break; current = parent;
    }
    let group = groups.get(root.clave);
    if (!group) { group = { root, covered: [] }; groups.set(root.clave, group); }
    group.covered.push(session.clave);
  }
  return [...groups.values()];
}
