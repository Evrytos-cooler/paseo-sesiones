import {
  getPaseoClient,
  type PluginWorkspacePanelProps,
  useHosts,
  useRpc,
  useSettings,
} from "@getpaseo/plugin/client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon, Modal } from "@getpaseo/plugin/client/react-native";
import { Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { desarchivar } from "../shared/desarchivar";
import { T } from "./textos";
import { buildHierarchy, listAllPages, type WorkspaceInfo } from "./hierarchy";
import { useCatalog, type Catalog } from "./catalog";
import { synchronizeDefaultPanels } from "./default-panels";
import type { PanelSyncResult } from "./panel-sync";
import { sectionIsCollapsed, sortSessions } from "./session-list";
import { SwipeableSession } from "./swipeable-session";
import { CreationDialog, type CreationIntent } from "./new-session";
import { deleteSession } from "../shared/session-actions";
import {
  sessionPreferences,
  setCollapsed,
  type SessionPreferences,
} from "../shared/session-preferences";

// Sesiones agrupadas por workspace; el estado permanece en cada fila.

interface Sesion {
  clave: string;
  id: string;
  serverId: string;
  host: string;
  workspaceId: string | null;
  projectKey: string | null;
  projectName: string | null;
  workspaceName: string | null;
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

type Lugar =
  | { projectKey?: string; projectName: string; workspaceName?: string | null }
  | null
  | undefined;

// "mi-app / main"; si el workspace se llama como el proyecto, solo el proyecto.
function lugarDe(p: Lugar): string | null {
  if (!p) return null;
  const w = p.workspaceName?.trim();
  return w && w !== p.projectName ? `${p.projectName} / ${w}` : p.projectName;
}

type PluginTheme = PluginWorkspacePanelProps["theme"];

type Estado =
  | "trabajando"
  | "permiso"
  | "error"
  | "listo"
  | "reposo"
  | "archivada";

function aSesion(
  agent: Snapshot,
  serverId: string,
  host: string,
  project: Lugar,
  previous?: Sesion,
): Sesion {
  // An update may omit placement. Reuse it only while the agent stays in the same container.
  const placement =
    project === undefined &&
    previous?.workspaceId === (agent.workspaceId ?? null) &&
    previous?.cwd === agent.cwd
      ? previous
      : undefined;
  return {
    clave: `${serverId}:${agent.id}`,
    id: agent.id,
    serverId,
    host,
    workspaceId: agent.workspaceId ?? null,
    projectKey: project?.projectKey ?? placement?.projectKey ?? null,
    projectName: project?.projectName ?? placement?.projectName ?? null,
    workspaceName: project?.workspaceName ?? placement?.workspaceName ?? null,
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
  if (s.status === "running" || s.status === "initializing")
    return "trabajando";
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

// Una suscripción al directorio de agentes por cada host conectado en la app.
// getPaseoClient reutiliza la conexión de la app: no hace falta el plugin en los otros daemons.
function useSesionesDeHost(
  serverId: string,
  host: string,
  activo: boolean,
): Map<string, Sesion> {
  const [sesiones, setSesiones] = useState<Map<string, Sesion>>(
    () => new Map(),
  );

  useEffect(() => {
    if (!activo) return undefined;
    const vida = new AbortController();
    let soltar: (() => void) | undefined;
    const cargar = (
      entries: readonly { agent: Snapshot; project?: Lugar }[],
    ) => {
      const m = new Map<string, Sesion>();
      for (const { agent, project } of entries)
        if (!agent.internal)
          m.set(agent.id, aSesion(agent, serverId, host, project));
      setSesiones(m);
    };
    const client = getPaseoClient(serverId);
    const options = {
      includeBackground: true,
      filter: { includeArchived: true, includeBackground: true },
      sort: [{ key: "updated_at" as const, direction: "desc" as const }],
      signal: vida.signal,
    };
    let owned: { release(): Promise<void> } | undefined;
    let loading = false,
      again = false;
    const reload = async () => {
      if (vida.signal.aborted) return;
      if (loading) {
        again = true;
        return;
      }
      loading = true;
      do {
        again = false;
        try {
          const entries = await listAllPages((cursor) =>
            client.agents.list({
              ...options,
              page: { limit: 200, ...(cursor ? { cursor } : {}) },
            }),
          );
          if (!vida.signal.aborted && !again) cargar(entries);
        } catch (error) {
          if (!vida.signal.aborted)
            console.error(`[sesiones] could not load agents of ${host}`, error);
        }
      } while (again && !vida.signal.aborted);
      loading = false;
    };
    void client.agents
      .list({ ...options, subscribe: {}, page: { limit: 200 } })
      .then((result) => {
        if (vida.signal.aborted) {
          void result.subscription.release().catch(() => {});
          return;
        }
        owned = result.subscription;
        soltar = result.subscription.subscribe({
          snapshot: () => {
            void reload();
          },
          update: (message) => {
            if (message.type !== "agent_update") return;
            if (loading) again = true;
            const u = message.payload;
            setSesiones((prev) => {
              const m = new Map(prev);
              if (u.kind === "upsert") {
                if (u.agent.internal) m.delete(u.agent.id);
                else
                  m.set(
                    u.agent.id,
                    aSesion(
                      u.agent,
                      serverId,
                      host,
                      u.project,
                      prev.get(u.agent.id),
                    ),
                  );
              } else m.delete(u.agentId);
              return m;
            });
          },
        });
        void reload();
      })
      .catch((error) => {
        if (!vida.signal.aborted)
          console.error(`[sesiones] could not subscribe to ${host}`, error);
      });
    return () => {
      vida.abort();
      soltar?.();
      void owned?.release().catch(() => {});
    };
  }, [serverId, host, activo]);

  return activo ? sesiones : VACIO;
}

const VACIO = new Map<string, Sesion>();
const EMPTY_PREFERENCES: SessionPreferences = {
  pinned: [],
  collapsed: { archivadas: true },
};

function Fuente({
  serverId,
  host,
  activo,
  onCambio,
  onCatalog,
  refresh,
}: {
  serverId: string;
  host: string;
  activo: boolean;
  refresh: number;
  onCambio: (serverId: string, sesiones: Map<string, Sesion>) => void;
  onCatalog: (serverId: string, catalog: Catalog) => void;
}) {
  const sesiones = useSesionesDeHost(serverId, host, activo);
  const catalog = useCatalog(serverId, activo, refresh);
  useEffect(() => onCambio(serverId, sesiones), [serverId, sesiones, onCambio]);
  useEffect(() => onCatalog(serverId, catalog), [serverId, catalog, onCatalog]);
  useEffect(() => () => onCambio(serverId, VACIO), [serverId, onCambio]);
  return null;
}

export function SesionesPanel({
  theme,
  layout,
  navigation,
  host,
  workspaceId,
}: PluginWorkspacePanelProps) {
  const [panelSync, setPanelSync] = useState<PanelSyncResult | "error" | null>(
    null,
  );
  useEffect(() => {
    let mounted = true;
    void synchronizeDefaultPanels(workspaceId, () => mounted)
      .then((result) => {
        if (mounted && !result.cancelled) setPanelSync(result);
      })
      .catch((error) => {
        console.error("[sesiones] default panel synchronization failed", error);
        if (mounted) setPanelSync("error");
      });
    return () => {
      mounted = false;
    };
  }, [workspaceId]);
  const hostsApp = useHosts();
  // Sin lista de hosts (cliente antiguo), al menos el del panel.
  const hosts =
    hostsApp.length > 0
      ? hostsApp
      : [{ serverId: host.id, label: host.label, status: "online" as const }];
  const [porHost, setPorHost] = useState<Record<string, Map<string, Sesion>>>(
    {},
  );
  const onCambio = useCallback((serverId: string, m: Map<string, Sesion>) => {
    setPorHost((prev) =>
      prev[serverId] === m ? prev : { ...prev, [serverId]: m },
    );
  }, []);
  const sesiones = useMemo(() => {
    const m = new Map<string, Sesion>();
    for (const h of hosts)
      for (const s of porHost[h.serverId]?.values() ?? []) m.set(s.clave, s);
    return m;
  }, [porHost, hosts]);
  const caidos = hosts.filter((h) => h.status !== "online");
  const [catalogs, setCatalogs] = useState<Record<string, Catalog>>({});
  const [refresh, setRefresh] = useState(0);
  const [intent, setIntent] = useState<CreationIntent | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const onCatalog = useCallback((serverId: string, catalog: Catalog) => {
    setCatalogs((prev) =>
      prev[serverId] === catalog ? prev : { ...prev, [serverId]: catalog },
    );
  }, []);
  const projects = hosts.flatMap((h) => catalogs[h.serverId]?.projects || []);
  const workspaces = hosts.flatMap(
    (h) => catalogs[h.serverId]?.workspaces || [],
  );
  const currentWorkspace = workspaces.find(
    (w) => w.serverId === host.id && w.id === workspaceId,
  );
  const currentProject = projects.find(
    (p) =>
      p.serverId === host.id && p.projectId === currentWorkspace?.projectId,
  );
  const workspaceSignature = (catalogs[host.id]?.workspaces || [])
    .map((w) => w.id)
    .sort()
    .join(",");
  useEffect(() => {
    if (!workspaceSignature) return;
    let mounted = true;
    void synchronizeDefaultPanels(workspaceId, () => mounted)
      .then((r) => {
        if (mounted && !r.cancelled) setPanelSync(r);
      })
      .catch(() => {
        if (mounted) setPanelSync("error");
      });
    return () => {
      mounted = false;
    };
  }, [workspaceId, workspaceSignature]);
  const preferences = useSettings(sessionPreferences);
  const saving = useRef(false);
  const [query, setQuery] = useState("");
  const values =
    preferences.status === "ready" ? preferences.values : EMPTY_PREFERENCES;
  const preferencesDisabled =
    preferences.status !== "ready" || preferences.saving;
  const savePreferences = async (next: SessionPreferences) => {
    if (preferences.status !== "ready" || preferences.saving || saving.current)
      return;
    saving.current = true;
    try {
      await preferences.save(next, preferences.revision);
    } finally {
      saving.current = false;
    }
  };
  const alternar = (key: string) =>
    void savePreferences(setCollapsed(values, key, !values.collapsed[key]));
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
    if (revealed) {
      setRevealed(null);
      return;
    }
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
      setFallos((f) => ({
        ...f,
        [s.clave]: error instanceof Error ? error.message : String(error),
      }));
    } finally {
      setRecuperando(null);
    }
  };

  const operate = async (s: Sesion, action: "archive" | "delete") => {
    if (actionLocks.current.has(s.clave) || recuperando === s.clave) return;
    actionLocks.current.add(s.clave);
    setBusy((prev) => ({ ...prev, [s.clave]: action }));
    setFallos(({ [s.clave]: _, ...rest }) => rest);
    try {
      if (action === "archive")
        await getPaseoClient(s.serverId).agents.ref(s.id).archive();
      else {
        if (s.serverId !== host.id) throw new Error(T.deleteOnHost);
        const result = await deleteRpc({ agentId: s.id, serverId: s.serverId });
        if (!result.ok) throw new Error(result.error || T.actionFailed);
        setPendingDelete(null);
      }
      setRevealed(null);
    } catch (e) {
      setFallos((prev) => ({
        ...prev,
        [s.clave]: e instanceof Error ? e.message : String(e),
      }));
    } finally {
      actionLocks.current.delete(s.clave);
      setBusy(({ [s.clave]: _, ...rest }) => rest);
    }
  };

  const tree = buildHierarchy(
    projects,
    workspaces,
    sortSessions([...sesiones.values()]),
    alcance === "workspace" ? { serverId: host.id, workspaceId } : undefined,
    query,
  );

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
      opcion: {
        flex: 1,
        paddingVertical: 5,
        borderRadius: 5,
        alignItems: "center" as const,
      },
      opcionActiva: { backgroundColor: theme.colors.surface2 },
      opcionTexto: {
        color: theme.colors.foregroundMuted,
        fontSize: 12,
        fontWeight: "600" as const,
      },
      opcionTextoActiva: { color: theme.colors.foreground },
      search: {
        flex: 1,
        minWidth: 0,
        minHeight: 44,
        color: theme.colors.foreground,
        paddingHorizontal: 10,
        fontSize: 13,
      },
      searchBox: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        borderWidth: 1,
        borderColor: theme.colors.border,
        borderRadius: 8,
        marginTop: 8,
      },
      action: {
        minWidth: 44,
        minHeight: 44,
        alignItems: "center" as const,
        justifyContent: "center" as const,
      },
      rowAction: {
        flex: 1,
        minWidth: 0,
        minHeight: mobile ? 44 : 32,
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 8,
        borderRadius: 5,
      },
      attention: {
        color: theme.colors.statusDanger,
        backgroundColor: tinte(theme.colors.statusDanger, "20"),
      },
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
        paddingVertical: mobile ? 2 : 1,
        paddingLeft: 9,
        paddingRight: 8,
        borderRadius: 6,
        borderLeftWidth: 3,
      },
      textos: { flex: 1, minWidth: 0, gap: 1 },
      titulo: {
        color: theme.colors.foreground,
        fontSize: 13,
        fontWeight: "500" as const,
      },
      detalle: { color: theme.colors.foregroundMuted, fontSize: 11 },
      pildora: {
        fontSize: 10,
        fontWeight: "700" as const,
        paddingHorizontal: 7,
        paddingVertical: 2,
        borderRadius: 9,
        overflow: "hidden" as const,
      },
      vacio: {
        color: theme.colors.foregroundMuted,
        fontSize: 12,
        paddingHorizontal: 6,
        fontStyle: "italic" as const,
      },
    }),
    [theme, layout.compact, mobile],
  );

  const fila = (s: Sesion) => {
    const e = estado(s);
    const c = colorDe(e, theme);
    const nombre = s.title?.trim() || s.id.slice(0, 7);
    const archivada = e === "archivada";
    const marcada = abierta === s.clave;
    const enCurso = recuperando === s.clave;
    const pending = busy[s.clave];
    const fallo = fallos[s.clave];
    return (
      <SwipeableSession
        key={s.clave}
        theme={theme}
        mobile={mobile}
        open={revealed === s.clave}
        disabled={Boolean(pending) || enCurso}
        canDelete={s.serverId === host.id}
        archived={archivada}
        name={nombre}
        onOpenChange={(open) =>
          setRevealed((current) =>
            open ? s.clave : current === s.clave ? null : current,
          )
        }
        onArchive={() => void operate(s, "archive")}
        onDelete={() => {
          setFallos(({ [s.clave]: _, ...rest }) => rest);
          setPendingDelete(s);
        }}
      >
        <View
          style={[
            st.fila,
            {
              borderLeftColor: c,
              backgroundColor: marcada
                ? theme.colors.surface1
                : tinte(c, archivada ? "00" : "14"),
              opacity: archivada && !enCurso ? 0.6 : 1,
            },
            marcada
              ? {
                  borderWidth: 1,
                  borderLeftWidth: 3,
                  borderColor: theme.colors.accent,
                  borderLeftColor: c,
                }
              : null,
          ]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={T.abrirSesion(nombre, T.estado[e])}
            accessibilityHint={mobile ? T.swipeHint : T.desktopHint}
            accessibilityActions={[
              { name: "showActions", label: T.showActions },
            ]}
            onAccessibilityAction={(event) => {
              if (event.nativeEvent.actionName === "showActions")
                setRevealed(s.clave);
            }}
            onLongPress={mobile ? () => setRevealed(s.clave) : undefined}
            disabled={!navigation || Boolean(pending) || enCurso}
            onPress={() => void abrir(s)}
            style={({ pressed }) => [
              st.rowAction,
              pressed ? { backgroundColor: theme.colors.surface2 } : null,
            ]}
          >
            <View style={st.textos}>
              <Text style={st.titulo} numberOfLines={1}>
                {nombre}
              </Text>
              {fallo ? (
                <Text
                  style={[st.detalle, { color: theme.colors.statusDanger }]}
                  numberOfLines={2}
                >
                  {T.actionFailed}: {fallo}
                </Text>
              ) : null}
            </View>
            <Text
              style={[
                st.pildora,
                { color: c, backgroundColor: tinte(c, "26") },
              ]}
            >
              {pending === "archive"
                ? T.archiving
                : pending === "delete"
                  ? T.deleting
                  : enCurso
                    ? T.recuperando
                    : T.estado[e]}
            </Text>
          </Pressable>
        </View>
      </SwipeableSession>
    );
  };

  const iconButton = (
    label: string,
    icon: "Plus" | "Search" | "FolderPlus",
    onPress: () => void,
    disabled = false,
  ) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        st.action,
        { opacity: disabled ? 0.35 : pressed ? 0.6 : 1 },
      ]}
    >
      <Icon name={icon} size={17} color={theme.colors.accent} />
    </Pressable>
  );
  const heading = (
    name: string,
    key: string,
    level: number,
    onAdd?: () => void,
    disabled = false,
  ) => (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        marginLeft: level * 10,
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={name}
        accessibilityState={{
          expanded: !sectionIsCollapsed(values.collapsed, key, query),
        }}
        disabled={preferencesDisabled || Boolean(query.trim())}
        onPress={() => alternar(key)}
        style={({ pressed }) => ({
          flex: 1,
          minWidth: 0,
          minHeight: 44,
          flexDirection: "row",
          alignItems: "center",
          gap: 6,
          opacity: pressed ? 0.6 : 1,
        })}
      >
        <Text style={{ color: theme.colors.foregroundMuted, width: 10 }}>
          {sectionIsCollapsed(values.collapsed, key, query) ? "▸" : "▾"}
        </Text>
        <Text
          numberOfLines={1}
          style={{
            flex: 1,
            minWidth: 0,
            color:
              level === 0
                ? theme.colors.foreground
                : theme.colors.foregroundMuted,
            fontSize: level === 0 ? 13 : 12,
            fontWeight: level === 0 ? "600" : "500",
          }}
        >
          {name}
        </Text>
      </Pressable>
      {onAdd
        ? iconButton(
            level === 0 ? `New workspace in ${name}` : T.newSessionIn(name),
            "Plus",
            onAdd,
            disabled,
          )
        : null}
    </View>
  );
  const workspaceNode = (
    w: ReturnType<typeof buildHierarchy<Sesion>>[number]["workspaces"][number],
  ) => {
    const key = `workspace:${w.key}`;
    const archiveKey = `archived:${w.key}`;
    const archivesCollapsed =
      !query.trim() && (values.collapsed[archiveKey] ?? true);
    return (
      <View key={w.key}>
        {heading(
          w.title || w.name,
          key,
          1,
          () => setIntent({ kind: "session", workspace: w }),
          !w.available || w.serverId !== host.id,
        )}
        {sectionIsCollapsed(values.collapsed, key, query) ? null : (
          <View style={{ marginLeft: 20, gap: mobile ? 4 : 2 }}>
            {w.sessions.map(fila)}
            {!w.sessions.length && !w.archived.length ? (
              <Text style={st.vacio}>{T.ninguna}</Text>
            ) : null}
            {w.archived.length ? (
              <>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded: !archivesCollapsed }}
                  disabled={preferencesDisabled || Boolean(query.trim())}
                  onPress={() =>
                    void savePreferences(
                      setCollapsed(values, archiveKey, !archivesCollapsed),
                    )
                  }
                  style={{ minHeight: 36, justifyContent: "center" }}
                >
                  <Text
                    style={{
                      fontSize: 11,
                      color: theme.colors.foregroundMuted,
                    }}
                  >
                    {archivesCollapsed ? "▸" : "▾"} {T.archivadas}
                  </Text>
                </Pressable>
                {archivesCollapsed ? null : w.archived.map(fila)}
              </>
            ) : null}
          </View>
        )}
      </View>
    );
  };

  return (
    <>
      <ScrollView
        style={st.root}
        contentContainerStyle={st.content}
        keyboardShouldPersistTaps="handled"
        onScrollBeginDrag={() => setRevealed(null)}
      >
        <View style={{ flexDirection: "row", alignItems: "center" }}>
          <Text
            numberOfLines={1}
            style={{
              flex: 1,
              minWidth: 0,
              color: theme.colors.foreground,
              fontSize: 14,
              fontWeight: "600",
            }}
          >
            {currentWorkspace?.title ||
              currentWorkspace?.name ||
              T.loadingWorkspace}
          </Text>
          {iconButton(
            "New workspace in current project",
            "FolderPlus",
            () => {
              if (currentProject)
                setIntent({ kind: "workspace", project: currentProject });
            },
            !currentProject,
          )}
          {iconButton("Search", "Search", () => {
            setSearchOpen((open) => !open);
            setQuery("");
          })}
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={T.newSessionIn(
            currentWorkspace?.name || T.esteWorkspace,
          )}
          disabled={!currentWorkspace}
          onPress={() => {
            if (currentWorkspace)
              setIntent({ kind: "session", workspace: currentWorkspace });
          }}
          style={({ pressed }) => ({
            minHeight: 44,
            flexDirection: "row",
            alignItems: "center",
            gap: 6,
            opacity: !currentWorkspace ? 0.35 : pressed ? 0.6 : 1,
          })}
        >
          <Icon name="Plus" color={theme.colors.accent} size={16} />
          <Text style={{ color: theme.colors.accent, fontSize: 12 }}>
            {T.newSession}
          </Text>
        </Pressable>
        {hosts.map((h) => (
          <Fuente
            key={h.serverId}
            serverId={h.serverId}
            host={h.label}
            activo={h.status === "online"}
            onCambio={onCambio}
            onCatalog={onCatalog}
            refresh={refresh}
          />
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
                <Text
                  style={[st.opcionTexto, activa ? st.opcionTextoActiva : null]}
                >
                  {texto}
                </Text>
              </Pressable>
            );
          })}
        </View>
        {searchOpen ? (
          <View style={st.searchBox}>
            <TextInput
              style={st.search}
              value={query}
              onChangeText={setQuery}
              placeholder="Search projects, workspaces or sessions"
              accessibilityLabel={T.search}
              placeholderTextColor={theme.colors.foregroundMuted}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="search"
            />
            {query ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={T.clearSearch}
                onPress={() => setQuery("")}
                style={st.action}
              >
                <Text
                  style={{ color: theme.colors.foregroundMuted, fontSize: 20 }}
                >
                  ×
                </Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
        {preferences.status === "loading" ? (
          <Text style={st.vacio}>{T.loadingPreferences}</Text>
        ) : null}
        {preferences.status === "error" ||
        preferences.status === "invalid" ||
        preferences.saveError ? (
          <View>
            <Text style={[st.vacio, { color: theme.colors.statusDanger }]}>
              {T.preferencesError}
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => void preferences.reload()}
              style={{
                minHeight: 44,
                justifyContent: "center",
                paddingHorizontal: 6,
              }}
            >
              <Text style={{ color: theme.colors.accent }}>
                {T.retryPreferences}
              </Text>
            </Pressable>
          </View>
        ) : null}
        {panelSync === "error" || (panelSync && panelSync.failed.length > 0) ? (
          <Text style={[st.vacio, { color: theme.colors.statusDanger }]}>
            {T.errorSincronizacion}
          </Text>
        ) : null}
        {hosts
          .filter((h) => catalogs[h.serverId]?.error)
          .map((h) => (
            <Pressable
              key={h.serverId}
              onPress={() => setRefresh((n) => n + 1)}
              style={{ minHeight: 44, justifyContent: "center" }}
            >
              <Text style={{ color: theme.colors.statusDanger }}>
                Could not load {h.label}. Tap to retry.
              </Text>
            </Pressable>
          ))}
        {tree.map((project) => (
          <View key={project.key}>
            {heading(
              `${hosts.length > 1 ? (hosts.find((h) => h.serverId === project.serverId)?.label || project.serverId) + " · " : ""}${project.projectCustomName || project.projectDisplayName}`,
              `project:${project.key}`,
              0,
              () => setIntent({ kind: "workspace", project }),
              !project.available || project.serverId !== host.id,
            )}
            {sectionIsCollapsed(
              values.collapsed,
              `project:${project.key}`,
              query,
            ) ? null : (
              <>
                {project.workspaces
                  .filter((w) => w.available || w.sessions.length > 0)
                  .map(workspaceNode)}
                {project.workspaces.some(
                  (w) => !w.available && !w.sessions.length,
                ) ? (
                  <View style={{ marginLeft: 10 }}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityState={{
                        expanded:
                          Boolean(query.trim()) ||
                          values.collapsed[`historical:${project.key}`] ===
                            false,
                      }}
                      disabled={preferencesDisabled || Boolean(query.trim())}
                      onPress={() =>
                        void savePreferences(
                          setCollapsed(
                            values,
                            `historical:${project.key}`,
                            values.collapsed[`historical:${project.key}`] ===
                              false,
                          ),
                        )
                      }
                      style={{ minHeight: 44, justifyContent: "center" }}
                    >
                      <Text
                        style={{
                          fontSize: 12,
                          color: theme.colors.foregroundMuted,
                        }}
                      >
                        {query.trim() ||
                        values.collapsed[`historical:${project.key}`] === false
                          ? "▾"
                          : "▸"}{" "}
                        Archived workspaces
                      </Text>
                    </Pressable>
                    {query.trim() ||
                    values.collapsed[`historical:${project.key}`] === false
                      ? project.workspaces
                          .filter((w) => !w.available && !w.sessions.length)
                          .map(workspaceNode)
                      : null}
                  </View>
                ) : null}
              </>
            )}
          </View>
        ))}
        {!tree.length ? (
          <Text style={st.vacio}>
            {query.trim()
              ? T.noMatches
              : catalogs[host.id]?.loaded
                ? T.ninguna
                : T.loadingWorkspace}
          </Text>
        ) : null}
        {caidos.length > 0 ? (
          <Text style={[st.vacio, { marginTop: 12 }]}>
            {T.sinConexion}: {caidos.map((h) => h.label).join(", ")}
          </Text>
        ) : null}
      </ScrollView>
      {intent ? (
        <CreationDialog
          theme={theme}
          navigation={navigation}
          intent={intent}
          ownerServerId={host.id}
          onClose={() => setIntent(null)}
          onCreated={() => setRefresh((n) => n + 1)}
        />
      ) : null}
      <Modal
        title={T.confirmDelete}
        open={pendingDelete !== null}
        onOpenChange={(open) => {
          if (!open && (!pendingDelete || !busy[pendingDelete.clave]))
            setPendingDelete(null);
        }}
      >
        <Modal.Content>
          <Text
            style={{ color: theme.colors.foreground, fontSize: 15 }}
            numberOfLines={3}
          >
            {pendingDelete?.title || pendingDelete?.id}
          </Text>
          <Text style={{ color: theme.colors.foregroundMuted }}>
            {T.deleteWarning}
          </Text>
          {pendingDelete && fallos[pendingDelete.clave] ? (
            <Text
              accessibilityRole="alert"
              style={{ color: theme.colors.statusDanger }}
            >
              {fallos[pendingDelete.clave]}
            </Text>
          ) : null}
          <View
            style={{
              flexDirection: "row",
              justifyContent: "flex-end",
              gap: 12,
            }}
          >
            <Pressable
              accessibilityRole="button"
              disabled={Boolean(pendingDelete && busy[pendingDelete.clave])}
              onPress={() => setPendingDelete(null)}
              style={{
                minHeight: 44,
                paddingHorizontal: 12,
                justifyContent: "center",
              }}
            >
              <Text style={{ color: theme.colors.foregroundMuted }}>
                {T.cancel}
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              disabled={!pendingDelete || Boolean(busy[pendingDelete.clave])}
              onPress={() => {
                if (pendingDelete) void operate(pendingDelete, "delete");
              }}
              style={{
                minHeight: 44,
                paddingHorizontal: 12,
                justifyContent: "center",
              }}
            >
              <Text style={{ color: theme.colors.statusDanger }}>
                {pendingDelete && busy[pendingDelete.clave]
                  ? T.deleting
                  : T.delete}
              </Text>
            </Pressable>
          </View>
        </Modal.Content>
      </Modal>
    </>
  );
}
