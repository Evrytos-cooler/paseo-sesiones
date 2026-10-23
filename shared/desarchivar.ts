import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

// Desarchiva un agente para poder abrir su pestaña. Solo ids de agente (hex y guiones),
// que es lo que llega a la línea de órdenes del servidor.
export const desarchivar = defineRpc({
  name: "sesiones.desarchivar",
  input: z.object({ agentId: z.string().regex(/^[0-9a-f][0-9a-f-]{7,63}$/i) }),
  output: z.object({ ok: z.boolean(), error: z.string().optional() }),
});
