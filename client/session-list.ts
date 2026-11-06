export interface ListSession {
  clave: string;
  id: string;
  title: string | null;
  projectName: string | null;
  lugar: string | null;
  cwd: string;
  host: string;
  model: string | null;
  updatedAt: string;
  status: string;
  archivedAt: string | null;
  requiresAttention: boolean;
  attentionReason: string | null;
  permisos: number;
}

export function filterSessions<T extends ListSession>(sessions: readonly T[], query: string): T[] {
  const terms = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  return sessions.filter(session => {
    const text = [session.title, session.projectName, session.lugar, session.cwd, session.host, session.model, session.id]
      .filter(Boolean).join(" ").toLocaleLowerCase();
    return terms.every(term => text.includes(term));
  });
}

export function sortSessions<T extends Pick<ListSession, "clave" | "updatedAt">>(sessions: readonly T[], pinned: readonly string[]): T[] {
  const pins = new Set(pinned);
  const activity = (value: string) => Date.parse(value) || 0;
  return [...sessions].sort((a, b) => Number(pins.has(b.clave)) - Number(pins.has(a.clave)) || activity(b.updatedAt) - activity(a.updatedAt));
}

export function needsAttention(session: ListSession): boolean {
  return !session.archivedAt && (session.permisos > 0 || session.attentionReason === "permission" || session.status === "error" || session.attentionReason === "error" || session.requiresAttention);
}

export function countAttention(sessions: readonly ListSession[]): number {
  return new Set(sessions.filter(needsAttention).map(session => session.clave)).size;
}

export function sectionIsCollapsed(collapsed: Readonly<Record<string, boolean>>, key: string, query: string): boolean {
  return query.trim() ? false : collapsed[key] ?? false;
}
