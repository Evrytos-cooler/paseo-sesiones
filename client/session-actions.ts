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
export function resolveProjectTarget(
  projects: readonly Project[],
  session: { serverId: string; cwd: string; projectKey: string | null },
): CreationTarget {
  const project = session.projectKey
    ? projects.find(
        (p) =>
          p.projectKey === session.projectKey ||
          p.projectId === session.projectKey,
      )
    : undefined;
  if (session.projectKey && !project)
    throw new Error(
      "Project is no longer available. Reopen Sessions and try again.",
    );
  const cwd = project?.projectRootPath || session.cwd;
  if (!cwd) throw new Error("Workspace directory is unavailable.");
  return { serverId: session.serverId, cwd };
}
export interface ProviderInfo {
  provider: string;
  label?: string;
  enabled: boolean;
  status: string;
  models?: readonly {
    id: string;
    isDefault?: boolean;
    isSelectable?: boolean;
  }[];
}
export function providerModel(
  providers: readonly ProviderInfo[],
  id: string,
): string {
  const provider = providers.find(
    (p) => p.provider === id && p.enabled && p.status === "ready",
  );
  const models =
    provider?.models?.filter((m) => m.isSelectable !== false) || [];
  const model =
    (id === "codex" ? models.find((m) => m.id === "gpt-6.1-sol") : undefined) ||
    models.find((m) => m.isDefault) ||
    models[0];
  if (!provider || !model)
    throw new Error(
      "Selected provider is unavailable. Reopen the form and try again.",
    );
  return `${id}/${model.id}`;
}
export async function createEmptyWorkspace(
  client: Pick<PaseoApi, "workspaces">,
  project: { projectId: string; projectRootPath: string },
  name: string,
  idempotencyKey: string,
) {
  const title = name.trim();
  if (!title) throw new Error("Enter a workspace name.");
  if (!project.projectId || !project.projectRootPath)
    throw new Error("Project directory is unavailable.");
  return client.workspaces.create({
    source: {
      kind: "directory",
      path: project.projectRootPath,
      projectId: project.projectId,
    },
    title,
    idempotencyKey,
  });
}
export async function createEmptySession(
  client: Pick<PaseoApi, "workspaces">,
  target: CreationTarget,
  name: string,
  idempotencyKey?: string,
  provider = "codex/gpt-6.1-sol",
) {
  const title = name.trim();
  if (!title) throw new Error("Enter a session name.");
  if (!target.workspaceId) throw new Error("Select an existing workspace.");
  return client.workspaces
    .ref(target.workspaceId)
    .agents.create({
      ...(idempotencyKey ? { idempotencyKey } : {}),
      config: { provider },
      title,
    });
}
