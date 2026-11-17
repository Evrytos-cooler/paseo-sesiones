import { renameSession } from "../shared/session-actions";
import { execFile } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, dirname, join, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import type { RpcInput } from "@getpaseo/plugin";
import { deleteSession, deleteOwnedSession } from "../shared/session-actions";
import type { desarchivar } from "../shared/desarchivar";
import { deleteAgentReliably, type DeleteAgentDirectory } from "./delete-reliability";

const ejecutar = promisify(execFile);

// El SDK de plugins no expone la petición que usa el botón "Unarchive" de la app
// (refresh_agent_request): agents.ref(id).refresh() solo relee el estado. El CLI de Paseo sí la hace
// ("paseo agent reload"), pero lanzarlo cuesta 1,4 s solo en arrancar. Por eso se reutiliza su
// módulo de conexión: se carga y se conecta una vez al arrancar el plugin, y cada desarchivado
// queda en unos 160 ms. Si esa vía falla (no se encuentra el CLI, o una actualización de Paseo lo
// cambia por dentro), se lanza el CLI, que es lo documentado.

// Carpeta del paquete @getpaseo/cli. El daemon corre los plugins desde .../@getpaseo/server. Con el
// CLI de npm, el servidor va dentro del CLI (<cli>/node_modules/@getpaseo/server); en la app de
// escritorio, los dos van juntos en resources/app.asar/node_modules/@getpaseo. Si no está en
// ninguno de los dos sitios, la del comando paseo del PATH.
function carpetaCli(): string | null {
  const candidatas: string[] = [];
  const proceso = process.argv[1] ?? "";
  const marca = `${sep}node_modules${sep}@getpaseo${sep}server${sep}`;
  const i = proceso.indexOf(marca);
  if (i > 0) {
    const base = proceso.slice(0, i);
    candidatas.push(base, join(base, "node_modules", "@getpaseo", "cli"));
  }
  for (const dir of (process.env.PATH ?? "").split(delimiter)) {
    const bin = dir ? join(dir, "paseo") : "";
    if (!bin || !existsSync(bin)) continue;
    try {
      candidatas.push(dirname(dirname(realpathSync(bin))));
    } catch {
      // Enlace roto: se sigue con lo que haya.
    }
    break;
  }
  return candidatas.find((c) => existsSync(join(c, "dist", "utils", "client.js"))) ?? null;
}

// Ejecutable del CLI para el plan B. Dentro de app.asar no se puede ejecutar nada, así que en la app
// de escritorio se usa el lanzador que trae en resources/bin. En Windows va por la shell, que es la
// que sabe lanzar los .cmd.
const WINDOWS = process.platform === "win32";

function ejecutableCli(cli: string | null): string {
  if (!cli) return "paseo";
  const asar = cli.indexOf(`.asar${sep}`);
  if (asar > 0) {
    const lanzador = join(dirname(cli.slice(0, asar + ".asar".length)), "bin", WINDOWS ? "paseo.cmd" : "paseo");
    return existsSync(lanzador) ? lanzador : "paseo";
  }
  const bin = join(cli, "bin", "paseo");
  return !WINDOWS && existsSync(bin) ? bin : "paseo";
}

const CLI = carpetaCli();
const MODULO_CONEXION = CLI ? pathToFileURL(join(CLI, "dist", "utils", "client.js")).href : null;
const PASEO = ejecutableCli(CLI);
const HOME_PASEO = process.env.PASEO_HOME || join(homedir(), ".paseo");

type Daemon = {
  refreshAgent(agentId: string): Promise<unknown>;
  deleteAgent(agentId: string): Promise<void>;
  fetchAgent(input: { agentId: string }): Promise<{ agent: { status?: string | null } | null } | null>;
  cancelAgent(agentId: string): Promise<void>;
  getConnectionState(): { status: string };
  getLastServerInfoMessage(): { serverId: string } | null;
  close(): Promise<void>;
};
type ModuloConexion = { connectToDaemon(opciones: { target: { kind: "instance"; home: string } }): Promise<Daemon> };

let conexion: Promise<Daemon> | null = null;

function conectar(): Promise<Daemon> {
  if (conexion) return conexion;
  if (!MODULO_CONEXION) return Promise.reject(new Error("Paseo CLI not found"));
  // Ruta en una variable para que nadie intente resolverla al compilar el plugin.
  const ruta: string = MODULO_CONEXION;
  const nueva = (import(ruta) as Promise<ModuloConexion>).then((m) =>
    m.connectToDaemon({ target: { kind: "instance", home: HOME_PASEO } }),
  );
  conexion = nueva;
  nueva.catch(() => {
    if (conexion === nueva) conexion = null;
  });
  return nueva;
}

function olvidar(d: Promise<Daemon>) {
  if (conexion !== d) return;
  conexion = null;
  void d.then((c) => c.close()).catch(() => undefined);
}

function conPlazo<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolver, rechazar) => {
    const t = setTimeout(() => rechazar(new Error(`no response after ${ms / 1000} s`)), ms);
    p.then(
      (v) => (clearTimeout(t), resolver(v)),
      (e) => (clearTimeout(t), rechazar(e)),
    );
  });
}

export function precalentar() {
  conectar().catch((error: unknown) => console.error(`[sesiones] no direct daemon connection, falling back to the CLI: ${String(error)}`));
}

export async function cerrar() {
  const d = conexion;
  if (d) olvidar(d);
}

export async function desarchivarAgente({ agentId }: RpcInput<typeof desarchivar>) {
  const d = conectar();
  try {
    await conPlazo(
      d.then((c) => c.refreshAgent(agentId)),
      20_000,
    );
    return { ok: true };
  } catch (error: unknown) {
    olvidar(d);
    console.error(`[sesiones] direct connection failed for ${agentId}, falling back to the CLI: ${String(error)}`);
  }
  try {
    await ejecutar(PASEO, ["agent", "reload", agentId], { timeout: 90_000, shell: WINDOWS });
    return { ok: true };
  } catch (error: unknown) {
    const e = error as { code?: string; stderr?: string; message?: string };
    const motivo =
      e.code === "ENOENT" ? "Paseo CLI not found" : (e.stderr || e.message || String(error)).trim().split("\n").slice(-1)[0];
    console.error(`[sesiones] could not unarchive ${agentId}: ${motivo}`);
    return { ok: false, error: motivo };
  }
}

// La verificación de estado es una lectura skipQueue y normalmente tarda milisegundos.
const PLAZO_VERIFICACION_MS = 15_000;
// La cancelación es solo mejor esfuerzo: no debe añadir una espera de 60 s antes del borrado.
const PLAZO_CANCELACION_MS = 10_000;

// El cliente del CLI se crea con reconnect desactivado. Si el daemon se reinició, el socket
// cacheado queda muerto y toda operación posterior fallaría hasta recargar el plugin: se
// detecta antes de enviar nada y se abre una conexión nueva (esto no reenvía ninguna petición).
async function obtenerDaemon(): Promise<Daemon> {
  const prometida = conectar();
  const daemon = await conPlazo(prometida, 20_000);
  const estado = daemon.getConnectionState().status;
  if (estado !== "connected" && estado !== "connecting") {
    olvidar(prometida);
    return conPlazo(conectar(), 20_000);
  }
  return daemon;
}

function reiniciarSiDesconectado(daemon: Daemon) {
  const estado = daemon.getConnectionState().status;
  if (estado === "connected" || estado === "connecting" || !conexion) return;
  olvidar(conexion);
}

// A delete is never automatically retried after an uncertain response.
export async function eliminarAgente(input: RpcInput<typeof deleteSession>) {
  let daemon: Daemon;
  try {
    daemon = await obtenerDaemon();
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
  // Toda LECTURA de estado pide una conexión sana en cada llamada. Si el ACK del delete se
  // pierde por una caída del socket, la verificación posterior no puede reutilizar ese socket
  // muerto (se quedaría en uncertain para siempre): se reconecta y se lee el estado real.
  // Reconectar solo reenvía lecturas, nunca el DELETE, que sigue siendo de un solo envío.
  const leerAgente = async (id: string) => {
    const sano = await obtenerDaemon();
    // El daemon reconectado sigue siendo el del dueño: mismo serverId, o no se lee nada.
    if (sano.getLastServerInfoMessage()?.serverId !== input.serverId)
      throw new Error("Open Sessions on the session's own host to delete it.");
    const resultado = await conPlazo(sano.fetchAgent({ agentId: id }), PLAZO_VERIFICACION_MS);
    return resultado?.agent ?? null;
  };
  const directorio: DeleteAgentDirectory = {
    fetch: leerAgente,
    // Mejor esfuerzo y con plazo corto: un fallo o timeout no impide que el daemon interrumpa
    // el proceso durante closeAgent() del propio borrado.
    cancel: (id) =>
      conPlazo(daemon.cancelAgent(id), PLAZO_CANCELACION_MS).catch(() => undefined),
    // Sin plazo propio: el SDK ya impone su timeout de 60 s. Un plazo de 30 s aquí producía
    // fracasos ficticios cuando el daemon completaba el borrado unos segundos después.
    // Se invoca exactamente una vez; tras un fallo nunca se reenvía, se verifica estado.
    remove: (id) => daemon.deleteAgent(id),
  };
  try {
    // La validación de dueño se mantiene; el borrado fiable (preflight, un solo delete,
    // verificación de estado con conexión sana) va dentro del callback y nunca reenvía.
    await deleteOwnedSession(input, daemon.getLastServerInfoMessage()?.serverId, (id) =>
      deleteAgentReliably(directorio, id).then((veredicto) => {
        if (veredicto.kind === "deleted" || veredicto.kind === "already_gone") return;
        throw new Error(veredicto.reason);
      }),
    );
    return { ok: true };
  } catch (error) {
    // No reintenta nada: solo permite que la siguiente operación use una conexión sana.
    reiniciarSiDesconectado(daemon);
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

export async function renombrarAgente(input: RpcInput<typeof renameSession>) {
 try {
 const daemon = await conPlazo(conectar(), 20000);
 if (daemon.getLastServerInfoMessage()?.serverId !== input.serverId) throw new Error("Open Sessions on the session's own host to rename it.");
 await ejecutar(PASEO, ["agent", "update", input.agentId, "--name", input.name, "--home", HOME_PASEO], {timeout: 30000, shell: WINDOWS});
 return {ok:true};
 } catch(error) { return {ok:false,error:error instanceof Error ? error.message : String(error)}; }
}
