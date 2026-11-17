// Eliminación fiable de agentes.
//
// El daemon (handleDeleteAgentRequest) siempre termina emitiendo `agent_deleted`,
// incluso si el borrado de almacenamiento falla a medias, y borrar un id desconocido
// también se confirma (ENOENT se ignora). En cambio, si la respuesta se pierde por un
// timeout o una caída del socket, el cliente no puede distinguir "no enviado" de
// "completado". Por eso:
//   1. Se comprueba el estado ANTES de borrar (fetchAgent: null significa que ya no existe).
//   2. El DELETE se envía exactamente UNA vez. Nunca se reenvía automáticamente.
//   3. Ante cualquier error se VERIFICA el estado; solo el fetch decide el veredicto.
// No se toca ningún path del sistema de archivos: toda operación sale por el daemon del
// host dueño, así que no hay riesgo de borrar un subárbol equivocado.

export type DeleteOutcome =
  | { kind: "deleted" }
  | { kind: "already_gone" }
  // El preflight no pudo leer el estado. NO se ha enviado ningún delete, así que es seguro
  // reintentar (no se puede afirmar que el agente estuviera presente: verifiedPresent = false).
  | { kind: "preflight_failed"; reason: string; safeToRetry: true; verifiedPresent: false }
  // El agente seguía existiendo al verificar después del fallo: el borrado no se completó.
  | { kind: "failed"; reason: string; verifiedPresent: true }
  // No se pudo confirmar ni la desaparición ni la permanencia. No reintentar sin revisar.
  | { kind: "uncertain"; reason: string };

export interface AgentSnapshot {
  status?: string | null;
}

// Ciclos de vida con un proceso de proveedor activo o arrancando. En ambos el daemon
// acepta cancelAgent (con initializing sin run en curso responde not_running, no error) y
// closeAgent() del propio borrado también interrumpe, así que es un mejor esfuerzo.
const ACTIVE_STATUSES = new Set(["running", "initializing"]);

// Superficie mínima del daemon que necesita el flujo. Se inyecta para poder probarla sin
// socket ni Electron, igual que hace el CLI público (`paseo agent delete`).
export interface DeleteAgentDirectory {
  // Devuelve null cuando el agente ya no existe (el daemon no trata eso como error).
  fetch(agentId: string): Promise<AgentSnapshot | null>;
  // Mejor esfuerzo: un fallo de cancelación no debe impedir el borrado.
  cancel(agentId: string): Promise<void>;
  // Borrado real. Lanza si la respuesta no llega o el daemon responde con rpc_error.
  remove(agentId: string): Promise<void>;
}

export interface ReliabilityOptions {
  // Espera breve antes de verificar, para dar tiempo a que un borrado en curso se publique.
  verifyDelayMs?: number;
  sleep?(ms: number): Promise<void>;
}

const DEFAULT_VERIFY_DELAY_MS = 500;

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function reasonOf(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return String(error);
}

// Errores que NO garantizan que la petición llegara al daemon o que su respuesta volviera.
// El resto (rpc_error del daemon, validación, etc.) se trata igual de forma conservadora:
// siempre se verifica estado, nunca se reenvía.
const UNCERTAIN_CODES = new Set([
  "DAEMON_REQUEST_TIMEOUT",
  "DAEMON_CONNECTION_LOST",
  "DAEMON_UNREACHABLE",
  "AUTH_REQUIRED",
  "AUTH_FAILED",
]);

export function isUncertainError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const e = error as { name?: string; code?: unknown; message?: string };
  if (typeof e.code === "string" && UNCERTAIN_CODES.has(e.code)) return true;
  if (e.name === "DaemonConnectionError") return true;
  const message = (e.message ?? "").toLowerCase();
  return (
    message.includes("timed out") ||
    message.includes("timeout") ||
    message.includes("not connected") ||
    message.includes("connection lost") ||
    message.includes("transport")
  );
}

export async function deleteAgentReliably(
  directory: DeleteAgentDirectory,
  agentId: string,
  options: ReliabilityOptions = {},
): Promise<DeleteOutcome> {
  const sleep = options.sleep ?? defaultSleep;
  const verifyDelayMs = options.verifyDelayMs ?? DEFAULT_VERIFY_DELAY_MS;

  // 1. Preflight. Si el agente ya no existe, éxito idempotente sin enviar ningún delete.
  let snapshot: AgentSnapshot | null;
  try {
    snapshot = await directory.fetch(agentId);
  } catch (error) {
    // No se ha enviado nada destructivo: el fallo es seguro de reintentar por el usuario.
    // No se puede afirmar que el agente existiera, así que verifiedPresent es false.
    return {
      kind: "preflight_failed",
      reason: `Cannot confirm session before deletion: ${reasonOf(error)}`,
      safeToRetry: true,
      verifiedPresent: false,
    };
  }
  if (snapshot === null) return { kind: "already_gone" };

  // 2. El CLI público cancela primero si estaba en curso. Mejor esfuerzo, como allí.
  if (snapshot.status && ACTIVE_STATUSES.has(snapshot.status)) {
    try {
      await directory.cancel(agentId);
    } catch {
      // closeAgent() del daemon ya interrumpe durante el borrado; no es bloqueante.
    }
  }

  // 3. Un único delete. Nada de reenvíos automáticos bajo ningún resultado.
  try {
    await directory.remove(agentId);
    return { kind: "deleted" };
  } catch (error) {
    const reason = reasonOf(error);
    // 4. Toda respuesta de error (incluso un rpc_error explícito) se contrasta con el
    // estado real, porque el daemon puede haber completado el borrado y fallar otra cosa.
    await sleep(verifyDelayMs);
    let after: AgentSnapshot | null;
    try {
      after = await directory.fetch(agentId);
    } catch (verifyError) {
      return {
        kind: "uncertain",
        reason: `Deletion response was uncertain (${reason}) and state could not be checked: ${reasonOf(verifyError)}`,
      };
    }
    if (after === null) {
      // El agente desapareció: el daemon completó el borrado aunque la respuesta se perdiera.
      return { kind: "deleted" };
    }
    if (isUncertainError(error)) {
      return {
        kind: "uncertain",
        reason: `Deletion response was uncertain and the session still exists: ${reason}`,
      };
    }
    return { kind: "failed", reason, verifiedPresent: true };
  }
}
