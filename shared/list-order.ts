import { defineSettings, settingsRpc } from "@getpaseo/plugin";
import { z } from "zod";
export const listOrder = defineSettings({
  id: "list-order",
  scope: "host",
  version: 1,
  schema: z.object({
    groups: z.record(z.string(), z.array(z.string())).default({}),
  }),
});
export const listOrderRpc = settingsRpc(listOrder.id);
