import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

export const deleteSession = defineRpc({
  name: "sesiones.delete",
  input: z.object({ agentId: z.string().uuid(), serverId: z.string().min(1) }),
  output: z.object({ ok: z.boolean(), error: z.string().optional() }),
});
export async function deleteOwnedSession(
  target: { serverId: string; agentId: string },
  localServerId: string | undefined,
  remove: (id: string) => Promise<void>,
): Promise<void> {
  if (!localServerId || target.serverId !== localServerId) throw new Error("Open Sessions on the session's own host to delete it.");
  await remove(target.agentId);
}

export const renameSession = defineRpc({
 name: "sesiones.rename", input: z.object({agentId: z.string().uuid(), serverId: z.string().min(1), name: z.string().trim().min(1).max(200)}),
 output: z.object({ok: z.boolean(), error: z.string().optional()}),
});
