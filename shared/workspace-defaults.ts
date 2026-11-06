import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";
// Defaults are plugin metadata; empty workspaces do not own an agent configuration.
export const workspaceDefaults = defineSettings({
  id: "workspace-defaults",
  scope: "host",
  version: 1,
  schema: z.object({ providers: z.record(z.string(), z.string()).default({}) }),
});
