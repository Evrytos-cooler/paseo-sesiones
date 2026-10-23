import type { PluginClientContext } from "@getpaseo/plugin/client";
import { SesionesPanel } from "./client/sesiones";
import { T } from "./client/textos";

export default function contribute(client: PluginClientContext) {
  client.addWorkspacePanel({
    id: "sesiones",
    title: T.titulo,
    icon: "ListChecks",
    context: "workspace",
    locations: ["explorer", "workspace"],
    Component: SesionesPanel,
  });
  client.addCommandCenterItem({
    id: "abrir-sesiones",
    title: T.abrirPanel,
    icon: "ListChecks",
    context: "workspace",
    onSelect({ openPanel }) {
      openPanel("sesiones", { location: "explorer" });
    },
  });
  return () => {};
}
