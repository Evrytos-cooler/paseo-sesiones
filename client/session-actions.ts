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
export async function createEmptySession(client: Pick<PaseoApi, "agents" | "workspaces">, target: CreationTarget, name: string, idempotencyKey?: string) {
  const title = name.trim();
  if (!title) throw new Error("Enter a session name.");
  const request = { ...(idempotencyKey ? { idempotencyKey } : {}), config: { provider: "codex/gpt-6.1-sol" }, title };
  return target.workspaceId
    ? client.workspaces.ref(target.workspaceId).agents.create(request)
    : client.agents.create({ ...request, cwd: target.cwd });
}
