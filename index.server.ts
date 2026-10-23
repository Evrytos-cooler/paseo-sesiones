import type { PluginServerContext } from "@getpaseo/plugin/server";
import { cerrar, desarchivarAgente, precalentar } from "./server/desarchivar";
import { desarchivar } from "./shared/desarchivar";

export default function contribute(server: PluginServerContext) {
  server.handle(desarchivar, desarchivarAgente);
  precalentar();
  return cerrar;
}
