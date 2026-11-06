import type { PluginServerContext } from "@getpaseo/plugin/server";
import { cerrar, desarchivarAgente, precalentar } from "./server/desarchivar";
import { desarchivar } from "./shared/desarchivar";
import { sessionPreferences } from "./shared/session-preferences";

export default function contribute(server: PluginServerContext) {
  server.registerSettings(sessionPreferences);
  server.handle(desarchivar, desarchivarAgente);
  precalentar();
  return cerrar;
}
