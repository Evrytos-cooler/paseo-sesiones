import type { PluginServerContext } from "@getpaseo/plugin/server";
import {
  cerrar,
  desarchivarAgente,
  precalentar,
  eliminarAgente,
} from "./server/desarchivar";
import { desarchivar } from "./shared/desarchivar";
import { deleteSession } from "./shared/session-actions";
import { sessionPreferences } from "./shared/session-preferences";

import { workspaceDefaults } from "./shared/workspace-defaults";

export default function contribute(server: PluginServerContext) {
  server.registerSettings(sessionPreferences);
  server.registerSettings(workspaceDefaults);
  server.handle(desarchivar, desarchivarAgente);
  server.handle(deleteSession, eliminarAgente);
  precalentar();
  return cerrar;
}
