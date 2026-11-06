import { getPaseoClient, type PluginWorkspacePanelProps, useHosts, useRpc, useSettings } from "@getpaseo/plugin/client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Modal } from "@getpaseo/plugin/client/react-native";
import { Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { desarchivar } from "../shared/desarchivar";
import { T } from "./textos";
import { groupWorkspaceSessions } from "./workspace-groups";
import { synchronizeDefaultPanels } from "./default-panels";
import type { PanelSyncResult } from "./panel-sync";
import { countAttention, filterSessions, sectionIsCollapsed, sortSessions } from "./session-list";
import { SwipeableSession } from "./swipeable-session";
import { NewSessionButton } from "./new-session";
import { resolveProjectTarget } from "./session-actions";
import { deleteSession } from "../shared/session-actions";
import { sessionPreferences, setCollapsed, type SessionPreferences } from "../shared/session-preferences";

// Sesiones agrupadas por workspace; el estado permanece en cada fila.

interface Sesion {
  clave: string;
  id: string;
  serverId: string;
  host: string;
  workspaceId: string | null;
  projectKey: string | null;
  projectName: string | null;
  lugar: string | null;
  title: string | null;
  status: string;
  cwd: string;
  model: string | null;
  updatedAt: string;
  archivedAt: string | null;
  requiresAttention: boolean;
  attentionReason: "finished" | "error" | "permission" | null;
  permisos: number;
}

type Snapshot = {
  id: string;
  title: string | null;
  status: string;
  cwd: string;
  model?: string | null;
  workspaceId?: string;
  updatedAt: string;
  archivedAt?: string | null;
  requiresAttention?: boolean;
  attentionReason?: "finished" | "error" | "permission" | null;
  pendingPermissions?: readonly unknown[];
  internal?: boolean;
};

type Lugar = { projectKey?: string; projectName: string; workspaceName?: string | null } | null | undefined;

// "mi-app / main"; si el workspace se llama como el proyecto, solo el proyecto.
function lugarDe(p: Lugar): string | null {
  if (!p) return null;
  const w = p.workspaceName?.trim();
  return w && w !== p.projectName ? `${p.projectName} / ${w}` : p.projectName;
}

type PluginTheme = PluginWorkspacePanelProps["theme"];

type Estado = "trabajando" | "permiso" | "error" | "listo" | "reposo" | "archivada";

const MAX_ARCHIVADAS = 40;

function aSesion(agent: Snapshot, serverId: string, host: string, project: Lugar, previous?: Sesion): Sesion {
  // An update may omit placement. Reuse it only while the agent stays in the same container.
  const placement = project === undefined && previous?.workspaceId === (agent.workspaceId ?? null) && previous?.cwd === agent.cwd
    ? previous : undefined;
  return {
    clave: `${serverId}:${agent.id}`,
    id: agent.id,
    serverId,
    host,
    workspaceId: agent.workspaceId ?? null,
    projectKey: project?.projectKey ?? placement?.projectKey ?? null,
    projectName: project?.projectName ?? placement?.projectName ?? null,
    lugar: lugarDe(project) ?? placement?.lugar ?? null,
    title: agent.title,
    status: agent.status,
    cwd: agent.cwd,
    model: agent.model ?? null,
    updatedAt: agent.updatedAt,
    archivedAt: agent.archivedAt ?? null,
    requiresAttention: agent.requiresAttention ?? false,
    attentionReason: agent.attentionReason ?? null,
    permisos: agent.pendingPermissions?.length ?? 0,
  };
}

function estado(s: Sesion): Estado {
  if (s.archivedAt) return "archivada";
  if (s.permisos > 0 || s.attentionReason === "permission") return "permiso";
  if (s.status === "error" || s.attentionReason === "error") return "error";
  if (s.status === "running" || s.status === "initializing") return "trabajando";
  if (s.requiresAttention) return "listo";
  return "reposo";
}

function colorDe(e: Estado, theme: PluginTheme): string {
  switch (e) {
    case "trabajando":
      return theme.colors.statusWarning;
    case "permiso":
    case "error":
      return theme.colors.statusDanger;
    case "listo":
      return theme.colors.statusSuccess;
    case "reposo":
      return theme.colors.foregroundMuted;
    case "archivada":
      return theme.colors.border;
  }
}

// Tinte translúcido de un color hex del tema; si no es #rrggbb, sin tinte.
function tinte(color: string, alfa: string): string {
  return /^#[0-9a-f]{6}$/i.test(color) ? `${color}${alfa}` : "transparent";
}

function hace(iso: string, ahora: number): string {
  const s = Math.max(0, Math.round((ahora - Date.parse(iso)) / 1000));
  if (s < 60) return T.ahora;
  if (s < 3600) return T.haceMin(Math.floor(s / 60));
  if (s < 86400) return T.haceH(Math.floor(s / 3600));
  return T.haceD(Math.floor(s / 86400));
}

function motivo(s: Sesion, e: Estado): string | null {
  if (e === "permiso") return s.permisos > 1 ? T.permisosPendientes(s.permisos) : T.permisoPendiente;
  if (e === "error") return T.haFallado;
  if (e === "listo") return T.terminadoSinRevisar;
  return null;
}

// Una suscripción al directorio de agentes por cada host conectado en la app.
// getPaseoClient reutiliza la conexión de la app: no hace falta el plugin en los otros daemons.
function useSesionesDeHost(serverId: string, host: string, activo: boolean): Map<string, Sesion> {
  const [sesiones, setSesiones] = useState<Map<string, Sesion>>(() => new Map());

  useEffect(() => {
    if (!activo) return undefined;
    const vida = new AbortController();
    let soltar: (() => void) | undefined;
    const cargar = (entries: readonly { agent: Snapshot; project?: Lugar }[]) => {
      const m = new Map<string, Sesion>();
      for (const { agent, project } of entries)
        if (!agent.internal) m.set(agent.id, aSesion(agent, serverId, host, project));
      setSesiones(m);
    };
    getPaseoClient(serverId)
      .agents.list({
        subscribe: {},
        includeBackground: true,
        filter: { includeArchived: true, includeBackground: true },
        sort: [{ key: "updated_at", direction: "desc" }],
        page: { limit: 200 },
        signal: vida.signal,
      })
      .then((resultado) => {
        if (vida.signal.aborted) return undefined;
        cargar(resultado.entries);
        soltar = resultado.subscription.subscribe({
          snapshot: ({ entries }) => cargar(entries),
          update: (message) => {
            if (message.type !== "agent_update") return;
            const u = message.payload;
            setSesiones((prev) => {
              const m = new Map(prev);
              if (u.kind === "upsert") {
                if (u.agent.internal) m.delete(u.agent.id);
                // Un upsert puede venir sin proyecto: se conserva el que ya teníamos.
                else m.set(u.agent.id, aSesion(u.agent, serverId, host, u.project, prev.get(u.agent.id)));
              } else {
                m.delete(u.agentId);
              }
              return m;
            });
          },
        });
        return undefined;
      })
      .catch((error: unknown) => {
        if (!vida.signal.aborted) console.error(`[sesiones] could not subscribe to the agents of ${host}`, error);
      });
    return () => {
      vida.abort();
      soltar?.();
    };
  }, [serverId, host, activo]);

  return activo ? sesiones : VACIO;
}

const VACIO = new Map<string, Sesion>();
const EMPTY_PREFERENCES: SessionPreferences = { pinned: [], collapsed: { archivadas: true } };

// Nombre legible de cada modelo tal como lo da su proveedor en ese host. Sin él se muestra el id.
function useNombresDeModelo(serverId: string, activo: boolean): Map<string, string> {
  const [nombres, setNombres] = useState<Map<string, string>>(() => new Map());

  useEffect(() => {
    if (!activo) return undefined;
    let vivo = true;
    getPaseoClient(serverId)
      .providers.waitForReady()
      .then(({ entries }) => {
        if (!vivo) return;
        const m = new Map<string, string>();
        for (const proveedor of entries)
          for (const modelo of proveedor.models ?? []) {
            m.set(modelo.id, modelo.label);
            for (const alias of modelo.aliases ?? []) m.set(alias, modelo.label);
          }
        setNombres(m);
      })
      .catch((error: unknown) => {
        if (vivo) console.error(`[sesiones] no model names from ${serverId}`, error);
      });
    return () => {
      vivo = false;
    };
  }, [serverId, activo]);

  return nombres;
}

// Cada host monta su propio componente invisible para poder usar hooks por host.
function Fuente({
  serverId,
  host,
  activo,
  onCambio,
}: {
  serverId: string;
  host: string;
  activo: boolean;
  onCambio: (serverId: string, sesiones: Map<string, Sesion>) => void;
}) {
  const crudas = useSesionesDeHost(serverId, host, activo);
  const nombres = useNombresDeModelo(serverId, activo);
  const sesiones = useMemo(() => {
    if (nombres.size === 0) return crudas;
    const m = new Map<string, Sesion>();
    for (const [id, s] of crudas) {
      const nombre = s.model ? nombres.get(s.model) : undefined;
      m.set(id, nombre ? { ...s, model: nombre } : s);
    }
    return m;
  }, [crudas, nombres]);
  useEffect(() => onCambio(serverId, sesiones), [serverId, sesiones, onCambio]);
  useEffect(() => () => onCambio(serverId, VACIO), [serverId, onCambio]);
  return null;
}

function useAhora(): number {
  const [ahora, setAhora] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setAhora(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  return ahora;
}

export function SesionesPanel({ theme, layout, navigation, host, workspaceId }: PluginWorkspacePanelProps) {
  const [panelSync, setPanelSync] = useState<PanelSyncResult | "error" | null>(null);
  useEffect(() => {
    let mounted = true;
    void synchronizeDefaultPanels(workspaceId, () => mounted)
      .then(result => { if (mounted && !result.cancelled) setPanelSync(result); })
      .catch(error => {
        console.error("[sesiones] default panel synchronization failed", error);
        if (mounted) setPanelSync("error");
      });
    return () => { mounted = false; };
  }, [workspaceId]);
  const hostsApp = useHosts();
  // Sin lista de hosts (cliente antiguo), al menos el del panel.
  const hosts = hostsApp.length > 0 ? hostsApp : [{ serverId: host.id, label: host.label, status: "online" as const }];
  const [porHost, setPorHost] = useState<Record<string, Map<string, Sesion>>>({});
  const onCambio = useCallback((serverId: string, m: Map<string, Sesion>) => {
    setPorHost((prev) => (prev[serverId] === m ? prev : { ...prev, [serverId]: m }));
  }, []);
  const sesiones = useMemo(() => {
    const m = new Map<string, Sesion>();
    for (const h of hosts) for (const s of porHost[h.serverId]?.values() ?? []) m.set(s.clave, s);
    return m;
  }, [porHost, hosts]);
  const varios = useMemo(() => new Set([...sesiones.values()].map((s) => s.serverId)).size > 1, [sesiones]);
  const caidos = hosts.filter((h) => h.status !== "online");
  const ahora = useAhora();
  const preferences = useSettings(sessionPreferences);
  const saving = useRef(false);
  const [query, setQuery] = useState("");
  const values = preferences.status === "ready" ? preferences.values : EMPTY_PREFERENCES;
  const preferencesDisabled = preferences.status !== "ready" || preferences.saving;
  const savePreferences = async (next: SessionPreferences) => {
    if (preferences.status !== "ready" || preferences.saving || saving.current) return;
    saving.current = true;
    try { await preferences.save(next, preferences.revision); }
    finally { saving.current = false; }
  };
  const alternar = (key: string) => void savePreferences(setCollapsed(values, key, !values.collapsed[key]));
  const mobile = layout.platform !== "web";
  const [revealed, setRevealed] = useState<string | null>(null);
  const [busy, setBusy] = useState<Record<string, "archive" | "delete">>({});
  const actionLocks = useRef(new Set<string>());
  const [pendingDelete, setPendingDelete] = useState<Sesion | null>(null);
  const deleteRpc = useRpc(deleteSession);
  // El SDK no dice qué pestaña está enfocada: se marca la última abierta desde aquí.
  const [abierta, setAbierta] = useState<string | null>(null);
  const [alcance, setAlcance] = useState<"workspace" | "todos">("todos");
  // Una archivada no se abre con openAgent: Paseo la ignora. Se desarchiva primero en el
  // daemon (RPC del plugin) y luego se abre. Mientras, la fila dice "Recuperando".
  const desarchivarRpc = useRpc(desarchivar);
  const [recuperando, setRecuperando] = useState<string | null>(null);
  const [fallos, setFallos] = useState<Record<string, string>>({});
  const abrir = async (s: Sesion) => {
    if (revealed) { setRevealed(null); return; }
    if (actionLocks.current.has(s.clave)) return;
    setAbierta(s.clave);
    if (!s.archivedAt) {
      navigation?.openAgent({ agentId: s.id, serverId: s.serverId });
      return;
    }
    if (recuperando) return;
    setRecuperando(s.clave);
    setFallos(({ [s.clave]: _, ...resto }) => resto);
    try {
      if (s.serverId !== host.id) throw new Error(T.deleteOnHost);
      const r = await desarchivarRpc({ agentId: s.id });
      if (r.ok) navigation?.openAgent({ agentId: s.id, serverId: s.serverId });
      else setFallos((f) => ({ ...f, [s.clave]: r.error ?? T.noRecuperada }));
    } catch (error: unknown) {
      setFallos((f) => ({ ...f, [s.clave]: error instanceof Error ? error.message : String(error) }));
    } finally {
      setRecuperando(null);
    }
  };

  const operate = async (s: Sesion, action: "archive" | "delete") => {
    if (actionLocks.current.has(s.clave) || recuperando === s.clave) return;
    actionLocks.current.add(s.clave);
    setBusy(prev => ({ ...prev, [s.clave]: action }));
    setFallos(({ [s.clave]: _, ...rest }) => rest);
    try {
      if (action === "archive") await getPaseoClient(s.serverId).agents.ref(s.id).archive();
      else {
        if (s.serverId !== host.id) throw new Error(T.deleteOnHost);
        const result = await deleteRpc({ agentId: s.id, serverId: s.serverId });
        if (!result.ok) throw new Error(result.error || T.actionFailed);
        setPendingDelete(null);
      }
      setRevealed(null);
    } catch (e) {
      setFallos(prev => ({ ...prev, [s.clave]: e instanceof Error ? e.message : String(e) }));
    } finally {
      actionLocks.current.delete(s.clave);
      setBusy(({ [s.clave]: _, ...rest }) => rest);
    }
  };

  const grupos = useMemo(() => {
    const scope = [...sesiones.values()]
      .filter(s => alcance === "todos" || (s.serverId === host.id && s.workspaceId === workspaceId));
    const visible = filterSessions(scope, query);
    const actuales = sortSessions(visible.filter(s => !s.archivedAt));
    return {
      actuales,
      attention: countAttention(scope),
      workspaces: groupWorkspaceSessions(actuales).map(group => ({ ...group, sessions: sortSessions(group.sessions) })),
      archivadas: sortSessions(visible.filter(s => s.archivedAt)).slice(0, MAX_ARCHIVADAS),
    };
  }, [sesiones, alcance, workspaceId, host.id, query]);

  const st = useMemo(
    () => ({
      root: { flex: 1, backgroundColor: theme.colors.surface0 },
      content: { padding: layout.compact ? 8 : 10, gap: 4 },
      selector: {
        flexDirection: "row" as const,
        gap: 2,
        padding: 2,
        borderRadius: 7,
        backgroundColor: theme.colors.surface1,
        marginTop: 2,
      },
      opcion: { flex: 1, paddingVertical: 5, borderRadius: 5, alignItems: "center" as const },
      opcionActiva: { backgroundColor: theme.colors.surface2 },
      opcionTexto: { color: theme.colors.foregroundMuted, fontSize: 12, fontWeight: "600" as const },
      opcionTextoActiva: { color: theme.colors.foreground },
      search: { flex: 1, minWidth: 0, minHeight: 44, color: theme.colors.foreground, paddingHorizontal: 10, fontSize: 13 },
      searchBox: { flexDirection: "row" as const, alignItems: "center" as const, borderWidth: 1, borderColor: theme.colors.border, borderRadius: 8, marginTop: 8 },
      action: { minWidth: 44, minHeight: 44, alignItems: "center" as const, justifyContent: "center" as const },
      rowAction: { flex: 1, minWidth: 0, minHeight: 44, flexDirection: "row" as const, alignItems: "center" as const, gap: 8, borderRadius: 5 },
      attention: { color: theme.colors.statusDanger, backgroundColor: tinte(theme.colors.statusDanger, "20") },
      cabecera: {
        minHeight: 44,
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 6,
        marginTop: 14,
        marginBottom: 4,
        paddingHorizontal: 4,
      },
      cabeceraTexto: {
        color: theme.colors.foregroundMuted,
        fontSize: 11,
        fontWeight: "700" as const,
        letterSpacing: 0.6,
      },
      contador: {
        color: theme.colors.foregroundMuted,
        fontSize: 10,
        fontWeight: "700" as const,
        paddingHorizontal: 6,
        paddingVertical: 1,
        borderRadius: 8,
        backgroundColor: theme.colors.surface2,
        overflow: "hidden" as const,
      },
      fila: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 8,
        paddingVertical: 2,
        paddingLeft: 9,
        paddingRight: 8,
        borderRadius: 6,
        borderLeftWidth: 3,
      },
      textos: { flex: 1, minWidth: 0, gap: 1 },
      titulo: { color: theme.colors.foreground, fontSize: 13, fontWeight: "500" as const },
      detalle: { color: theme.colors.foregroundMuted, fontSize: 11 },
      pildora: {
        fontSize: 10,
        fontWeight: "700" as const,
        paddingHorizontal: 7,
        paddingVertical: 2,
        borderRadius: 9,
        overflow: "hidden" as const,
      },
      vacio: { color: theme.colors.foregroundMuted, fontSize: 12, paddingHorizontal: 6, fontStyle: "italic" as const },

    }),
    [theme, layout.compact],
  );

  const fila = (s: Sesion) => {
    const e = estado(s);
    const c = colorDe(e, theme);
    const nombre = s.title?.trim() || s.id.slice(0, 7);
    const archivada = e === "archivada";
    const marcada = abierta === s.clave;
    const donde = alcance === "todos" ? [varios ? s.host : null, s.lugar] : [];
    const detalle = [...donde, motivo(s, e) ?? s.model].filter(Boolean).join(" · ");
    const cuando = hace(s.archivedAt ?? s.updatedAt, ahora);
    const enCurso = recuperando === s.clave;
    const pending = busy[s.clave];
    const fallo = fallos[s.clave];
    return (
      <SwipeableSession key={s.clave} theme={theme} mobile={mobile} open={revealed === s.clave}
        disabled={Boolean(pending) || enCurso} canDelete={s.serverId === host.id} archived={archivada} name={nombre}
        onOpenChange={open => setRevealed(current => open ? s.clave : current === s.clave ? null : current)}
        onArchive={() => void operate(s, "archive")}
        onDelete={() => { setFallos(({ [s.clave]: _, ...rest }) => rest); setPendingDelete(s); }}>
      <View style={[
        st.fila,
        { borderLeftColor: c, backgroundColor: marcada ? theme.colors.surface1 : tinte(c, archivada ? "00" : "14"), opacity: archivada && !enCurso ? 0.6 : 1 },
        marcada ? { borderWidth: 1, borderLeftWidth: 3, borderColor: theme.colors.accent, borderLeftColor: c } : null,
      ]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={T.abrirSesion(nombre, T.estado[e])}
          accessibilityHint={mobile ? T.swipeHint : T.desktopHint}
          accessibilityActions={[{ name: "showActions", label: T.showActions }]}
          onAccessibilityAction={event => { if (event.nativeEvent.actionName === "showActions") setRevealed(s.clave); }}
          onLongPress={mobile ? () => setRevealed(s.clave) : undefined}
          disabled={!navigation || Boolean(pending) || enCurso}
          onPress={() => void abrir(s)}
          style={({ pressed }) => [st.rowAction, pressed ? { backgroundColor: theme.colors.surface2 } : null]}
        >
          <View style={st.textos}>
            <Text style={st.titulo} numberOfLines={1}>{nombre}</Text>
            <Text style={[st.detalle, motivo(s, e) ? { color: c, fontWeight: "600" } : null]} numberOfLines={1}>
              {detalle ? `${detalle} · ${cuando}` : cuando}
            </Text>
            {fallo ? <Text style={[st.detalle, { color: theme.colors.statusDanger }]} numberOfLines={2}>{T.actionFailed}: {fallo}</Text> : null}
          </View>
          <Text style={[st.pildora, { color: c, backgroundColor: tinte(c, "26") }]}>{pending === "archive" ? T.archiving : pending === "delete" ? T.deleting : enCurso ? T.recuperando : T.estado[e]}</Text>
        </Pressable>
      </View>
      </SwipeableSession>
    );
  };

  const seccion = (titulo: string, lista: Sesion[], clave: string, vacio: string, creation?: Sesion) => {
    const plegada = sectionIsCollapsed(values.collapsed, clave, query);
    const pending = countAttention(lista);
    const disabled = preferencesDisabled || Boolean(query.trim());
    return (
      <View key={clave}>
        <View style={{ flexDirection: "row", alignItems: "center" }}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: !plegada, disabled }}
          disabled={disabled}
          accessibilityLabel={plegada ? T.desplegar(titulo) : T.plegar(titulo)}
          onPress={() => alternar(clave)}
          style={({ pressed }) => [st.cabecera, { flex: 1, minWidth: 0 }, pressed ? { opacity: 0.6 } : null]}
        >
          <Text style={[st.cabeceraTexto, { width: 10 }]}>{plegada ? "▸" : "▾"}</Text>
          <Text style={[st.cabeceraTexto, { flex: 1, minWidth: 0 }]} numberOfLines={1}>{titulo}</Text>
          {pending > 0 ? <Text style={[st.contador, st.attention]} accessibilityLabel={T.pendingCount(pending)}>{T.pendingCount(pending)}</Text> : null}
          <Text style={st.contador}>{lista.length}</Text>
        </Pressable>
        {creation ? <NewSessionButton theme={theme} navigation={navigation} name={titulo} resolveTarget={async () => {
          const result = await getPaseoClient(creation.serverId).projects.list();
          return resolveProjectTarget(result.projects, creation);
        }} /> : null}
        </View>
        {plegada ? null : lista.length === 0 ? (
          <Text style={st.vacio}>{vacio}</Text>
        ) : (
          <View style={{ gap: 4 }}>{lista.map(fila)}</View>
        )}
      </View>
    );
  };

  return (
    <>
    <ScrollView style={st.root} contentContainerStyle={st.content} keyboardShouldPersistTaps="handled" onScrollBeginDrag={() => setRevealed(null)}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "flex-end" }}>
        <NewSessionButton theme={theme} navigation={navigation} name={T.esteWorkspace} resolveTarget={async () => {
          const workspace = await getPaseoClient(host.id).workspaces.ref(workspaceId).refresh();
          if (!workspace?.workspaceDirectory) throw new Error("Workspace directory is unavailable.");
          return { serverId: host.id, workspaceId, cwd: workspace.workspaceDirectory };
        }} />
      </View>
      {hosts.map((h) => (
        <Fuente key={h.serverId} serverId={h.serverId} host={h.label} activo={h.status === "online"} onCambio={onCambio} />
      ))}
      <View style={st.selector}>
        {(
          [
            ["workspace", T.esteWorkspace],
            ["todos", T.todos],
          ] as const
        ).map(([valor, texto]) => {
          const activa = alcance === valor;
          return (
            <Pressable
              key={valor}
              accessibilityRole="button"
              accessibilityState={{ selected: activa }}
              onPress={() => setAlcance(valor)}
              style={[st.opcion, activa ? st.opcionActiva : null]}
            >
              <Text style={[st.opcionTexto, activa ? st.opcionTextoActiva : null]}>{texto}</Text>
            </Pressable>
          );
        })}
      </View>
      <View style={st.searchBox}>
        <TextInput
          style={st.search}
          value={query}
          onChangeText={setQuery}
          placeholder={T.search}
          accessibilityLabel={T.search}
          placeholderTextColor={theme.colors.foregroundMuted}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
        />
        {query ? <Pressable accessibilityRole="button" accessibilityLabel={T.clearSearch} onPress={() => setQuery("")} style={st.action}>
          <Text style={{ color: theme.colors.foregroundMuted, fontSize: 20 }}>×</Text>
        </Pressable> : null}
      </View>
      <View style={[st.cabecera, { marginTop: 8 }]}>
        <Text style={[st.cabeceraTexto, { flex: 1 }]}>{T.activas}</Text>
        <Text style={[st.contador, grupos.attention > 0 ? st.attention : null]} accessibilityLabel={T.pendingCount(grupos.attention)}>{grupos.attention}</Text>
      </View>
      {preferences.status === "loading" ? <Text style={st.vacio}>{T.loadingPreferences}</Text> : null}
      {preferences.status === "error" || preferences.status === "invalid" || preferences.saveError ? <View>
        <Text style={[st.vacio, { color: theme.colors.statusDanger }]}>{T.preferencesError}</Text>
        <Pressable accessibilityRole="button" onPress={() => void preferences.reload()} style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: 6 }}>
          <Text style={{ color: theme.colors.accent }}>{T.retryPreferences}</Text>
        </Pressable>
      </View> : null}
      <Text style={[st.vacio, { marginTop: 8 }]} accessibilityLiveRegion="polite">
        {panelSync === null ? T.sincronizandoPaneles
          : panelSync === "error" || panelSync.failed.length > 0 ? T.errorSincronizacion
          : T.panelesSincronizados(panelSync.synced)}
      </Text>
      {alcance === "todos" ? (
        grupos.workspaces.length === 0 ? (
          <Text style={st.vacio}>{query.trim() ? T.noMatches : T.ninguna}</Text>
        ) : grupos.workspaces.map((group) =>
          seccion(varios ? `${group.host} · ${group.title}` : group.title, group.sessions, group.key, T.ninguna, group.sessions[0]),
        )
      ) : (
        <View style={{ gap: 4, marginTop: 12 }}>
          {grupos.actuales.length === 0 ? <Text style={st.vacio}>{query.trim() ? T.noMatches : T.ninguna}</Text> : grupos.actuales.map(fila)}
        </View>
      )}
      {seccion(T.archivadas, grupos.archivadas, "archivadas", T.ninguna)}
      {caidos.length > 0 ? (
        <Text style={[st.vacio, { marginTop: 12 }]}>{T.sinConexion}: {caidos.map((h) => h.label).join(", ")}</Text>
      ) : null}
    </ScrollView>
    <Modal title={T.confirmDelete} open={pendingDelete !== null} onOpenChange={open => { if (!open && (!pendingDelete || !busy[pendingDelete.clave])) setPendingDelete(null); }}>
      <Modal.Content>
        <Text style={{ color: theme.colors.foreground, fontSize: 15 }} numberOfLines={3}>{pendingDelete?.title || pendingDelete?.id}</Text>
        <Text style={{ color: theme.colors.foregroundMuted }}>{T.deleteWarning}</Text>
        {pendingDelete && fallos[pendingDelete.clave] ? <Text accessibilityRole="alert" style={{ color: theme.colors.statusDanger }}>{fallos[pendingDelete.clave]}</Text> : null}
        <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 12 }}>
          <Pressable accessibilityRole="button" disabled={Boolean(pendingDelete && busy[pendingDelete.clave])} onPress={() => setPendingDelete(null)} style={{ minHeight: 44, paddingHorizontal: 12, justifyContent: "center" }}>
            <Text style={{ color: theme.colors.foregroundMuted }}>{T.cancel}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" disabled={!pendingDelete || Boolean(busy[pendingDelete.clave])} onPress={() => { if (pendingDelete) void operate(pendingDelete, "delete"); }} style={{ minHeight: 44, paddingHorizontal: 12, justifyContent: "center" }}>
            <Text style={{ color: theme.colors.statusDanger }}>{pendingDelete && busy[pendingDelete.clave] ? T.deleting : T.delete}</Text>
          </Pressable>
        </View>
      </Modal.Content>
    </Modal>
    </>
  );
}
