import { renameSession } from "./shared/session-actions";
import { renombrarAgente } from "./server/desarchivar";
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

import { listOrder } from "./shared/list-order";
import { registerArchiveJobs } from "./server/archive-jobs";

export default function contribute(server: PluginServerContext) {
  server.registerSettings(sessionPreferences);
  server.registerSettings(workspaceDefaults);
  server.registerSettings(listOrder);
  server.handle(desarchivar, desarchivarAgente);
  server.handle(deleteSession, eliminarAgente);
  server.handle(renameSession, renombrarAgente);
  const stopArchives = registerArchiveJobs(server);
  precalentar();
  return async () => { await stopArchives(); await cerrar(); };
}
