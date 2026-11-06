import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

export const sessionPreferences = defineSettings({
  id: "session-list",
  scope: "host",
  version: 1,
  schema: z.object({
    pinned: z.array(z.string()).default([]),
    collapsed: z.record(z.string(), z.boolean()).default({ archivadas: true }),
  }),
});

export type SessionPreferences = z.infer<typeof sessionPreferences.schema>;

export function setPinned(values: SessionPreferences, key: string, pinned: boolean): SessionPreferences {
  const next = new Set(values.pinned);
  if (pinned) next.add(key);
  else next.delete(key);
  return { ...values, pinned: [...next] };
}

export function setCollapsed(values: SessionPreferences, key: string, collapsed: boolean): SessionPreferences {
  return { ...values, collapsed: { ...values.collapsed, [key]: collapsed } };
}
