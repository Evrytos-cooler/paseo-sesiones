import type { PaseoApi } from "@getpaseo/client";

export interface CreationTarget {
  serverId: string;
  cwd: string;
  workspaceId?: string;
}
interface Project {
  projectId: string;
  projectKey?: string;
  projectRootPath: string;
}
export function resolveProjectTarget(projects: readonly Project[], session: { serverId: string; cwd: string; projectKey: string | null }): CreationTarget {
  const project = session.projectKey
    ? projects.find(p => p.projectKey === session.projectKey || p.projectId === session.projectKey)
    : undefined;
  if (session.projectKey && !project) throw new Error("Project is no longer available. Reopen Sessions and try again.");
  const cwd = project?.projectRootPath || session.cwd;
  if (!cwd) throw new Error("Workspace directory is unavailable.");
  return { serverId: session.serverId, cwd };
}
export async function createEmptySession(client: Pick<PaseoApi, "agents" | "workspaces">, target: CreationTarget, provider: string, idempotencyKey?: string) {
  if (!/^[^/\s]+\/.+/.test(provider)) throw new Error('Choose an agent and model in "provider/model" format.');
  const request = idempotencyKey ? { idempotencyKey } : {};
  return target.workspaceId
    ? client.workspaces.ref(target.workspaceId).agents.create({ ...request, config: { provider } })
    : client.agents.create({ ...request, config: { provider }, cwd: target.cwd });
}

export interface AgentChoice {
  value: string;
  label: string;
  models: { value: string; label: string }[];
  defaultModel: string;
}
interface ProviderEntry {
  provider: string;
  status: string;
  label?: string;
  enabled?: boolean;
  models?: readonly { id: string; label?: string; isDefault?: boolean; isSelectable?: boolean }[];
}
export function sessionAgentChoices(entries: readonly ProviderEntry[]): AgentChoice[] {
  return entries.filter(p => p.enabled !== false && p.status === "ready").flatMap(p => {
    const available = (p.models ?? []).filter(m => m.isSelectable !== false && m.id.trim());
    if (!available.length) return [];
    const preferred = available.find(m => m.isDefault) ?? available[0];
    return [{ value: p.provider, label: p.label || p.provider,
      models: available.map(m => ({ value: `${p.provider}/${m.id}`, label: m.label || m.id })),
      defaultModel: `${p.provider}/${preferred.id}` }];
  });
}
