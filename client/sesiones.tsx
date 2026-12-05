import { useArchiveJobs } from "./use-archive-jobs";
import { ArchiveNotice } from "./archive-notice";
import { archiveBatchRoots } from "./archive-batch";
import { OrderSaveNotice } from "./order-save-notice";
import type { AgentPermissionRequest } from "@getpaseo/protocol/agent-types";
import { approvalNotices } from "./approval-notices";
import { ApprovalToast } from "./approval-toast";
import { useSessionShortcuts } from "./web";
import { SubagentOverlay } from "./subagent-overlay";
import { groupSubagents, isEmptySession, parentSessionId } from "./subagents";
import { SubagentIcons } from "./subagent-icons";
import { sessionDeletes } from "./deferred-delete";
import { UndoDeleteToast } from "./undo-delete-toast";
import { archiveUndoStore, type ArchiveUndoEntry } from "./archive-undo";
import { UndoArchiveToast } from "./archive-undo-toast";
import { familyIds, sortArchivedSessions } from "./archive-display";
import { sessionSelection } from "./session-selection";
import { ManageDialog, type ManageTarget } from "./manage-dialog";
import { Pressable } from "./hover-pressable";
import {
  getPaseoClient,
  type PluginWorkspacePanelProps,
  useHosts,
  useRpc,
} from "@getpaseo/plugin/client";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Icon, Modal, FlatList } from "@getpaseo/plugin/client/react-native";
import { type FlatList as NativeFlatList, Text, TextInput, View } from "react-native";
import { desarchivar } from "../shared/desarchivar";
import { T } from "./textos";
import { buildHierarchy, listAllPages, type WorkspaceInfo } from "./hierarchy";
import { useCatalog, type Catalog } from "./catalog";
import { synchronizeDefaultPanels } from "./default-panels";
import type { PanelSyncResult } from "./panel-sync";
import { sectionIsCollapsed } from "./session-list";
import { useManualOrder } from "./use-manual-order";
import { groupKey, orderItems, type Inventory } from "./manual-order";
import { DragProvider, SortableRow, type ScrollMetrics } from "./sortable";
import { StatusTag } from "./status-tag";
import { archiveTargets, canDeleteSelection, selectedInScope, type BatchProgress } from "./batch-actions";
import { BatchToolbar } from "./batch-controls";
import { SwipeableSession } from "./swipeable-session";
import { CreationDialog, type CreationIntent } from "./new-session";
import { deleteSession } from "../shared/session-actions";
import { usePreferences } from "./use-preferences";
import { useWorkspaceDefaults } from "./use-workspace-defaults";
import { createSharedSource } from "./shared-source";
import { createBootstrapDelivery } from "./directory-bootstrap";
import { createActiveDirectoryController, hasMissingWorkspaceSession } from "./active-directory";
import { SectionToggle } from "./section-toggle";
import { TruncatedTitle } from "./truncated-title";
import { hierarchyAppearance } from "./hierarchy-appearance";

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
  lastUserMessageAt?: string | null;
  parentAgentId?: string | null;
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
  lastUserMessageAt?: string | null;
  attentionReason?: "finished" | "error" | "permission" | null;
  pendingPermissions?: readonly AgentPermissionRequest[];
  internal?: boolean;
  parentAgentId?: string | null;
  labels?: Record<string, string>;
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
    parentAgentId: parentSessionId(agent, previous?.parentAgentId),
    lastUserMessageAt: agent.lastUserMessageAt === undefined ? previous?.lastUserMessageAt : agent.lastUserMessageAt,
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

interface HostDirectoryState {
  map: Map<string, Sesion>;
}
interface AgentSourceEntry {
  source: ReturnType<typeof createSharedSource<HostDirectoryState>>;
  reconcile?: () => void;
}
const EMPTY_DIRECTORY: HostDirectoryState = { map: new Map() };
const agentSources = new Map<string, AgentSourceEntry>();
export function stopAgentSources() { agentSources.forEach(entry => entry.source.dispose()); agentSources.clear(); }
// Una suscripción al directorio de agentes por cada host conectado en la app.
// getPaseoClient reutiliza la conexión de la app: no hace falta el plugin en los otros daemons.
// The full directory loads through a small parallel page pipeline so mobile first paint
// stays responsive while every page still arrives; live updates merge into the same map,
// and completed snapshots prune sessions archived or deleted while disconnected.
function useSesionesDeHost(
  serverId: string,
  host: string,
  activo: boolean,
  refresh: number,
  catalog: Catalog,
): Map<string, Sesion> {
  const entry = useMemo(() => {
    let existing = agentSources.get(serverId);
    if (!existing) {
      existing = { source: createSharedSource(EMPTY_DIRECTORY) };
      agentSources.set(serverId, existing);
    }
    return existing;
  }, [serverId]);
  const directory = useSyncExternalStore(entry.source.subscribe, entry.source.getSnapshot, entry.source.getSnapshot);
  const setDirectory = entry.source.update;
  useEffect(() => {
    if (!activo) return undefined;
    return entry.source.retain(() => {
    const vida = new AbortController();
    const controller = createActiveDirectoryController<Snapshot, Lugar, Sesion>(
      (agent, project, previous) => aSesion(agent, serverId, host, project, previous),
    );
    let soltar: (() => void) | undefined;
    let owned: { release(): Promise<void> } | undefined;
    let retrySubscription: ReturnType<typeof setTimeout> | undefined;
    let reconciling = false;
    const options = {
      scope: "active" as const,
      signal: vida.signal,
    };
    const clearNotices = (ids: readonly string[]) => {
      for (const id of ids) approvalNotices.remove(serverId, id);
    };
    const commit = (map: Map<string, Sesion>) => setDirectory({ map });
    const loadRest = async (startCursor: string | null | undefined, gen: number) => {
      let failed = false;
      if (startCursor) {
        let cursor: string | null | undefined = startCursor;
        const waiters: (() => void)[] = [];
        let running = 0;
        const worker = async () => {
          for (;;) {
            if (running >= 4) { await new Promise<void>(resolve => waiters.push(resolve)); continue; }
            const next = cursor;
            cursor = undefined;
            if (!next) return;
            running++;
            try {
              const page = await getPaseoClient(serverId).agents.list({ ...options, page: { limit: 200, cursor: next } });
              if (!vida.signal.aborted) {
                const { map, removedIds } = controller.mergePage(gen, page.entries);
                clearNotices(removedIds);
                commit(map);
                cursor = page.pageInfo.hasMore ? page.pageInfo.nextCursor : undefined;
              }
            } catch (error) {
              failed = true;
              if (!vida.signal.aborted) console.error(`[sesiones] could not load a page of ${host}`, error);
              return;
            } finally {
              running--;
              waiters.shift()?.();
            }
          }
        };
        await Promise.all([worker(), worker(), worker(), worker()]);
      }
      if (vida.signal.aborted || failed) {
        controller.abortSnapshot(gen);
        return;
      }
      const { map, prunedIds } = controller.finishSnapshot(gen);
      clearNotices(prunedIds);
      commit(map);
    };
    const handleSnapshot = (page: { entries: readonly { agent: Snapshot; project?: Lugar }[]; pageInfo: { hasMore?: boolean; nextCursor?: string | null } }) => {
      const { gen, map, removedIds } = controller.beginSnapshot(page.entries);
      clearNotices(removedIds);
      commit(map);
      void loadRest(page.pageInfo.hasMore ? page.pageInfo.nextCursor : undefined, gen);
    };
    entry.reconcile = () => {
      if (reconciling || vida.signal.aborted) return;
      let client;
      try { client = getPaseoClient(serverId); } catch { return; }
      reconciling = true;
      void client.agents
        .list({ ...options, page: { limit: 200 } })
        .then((page) => {
          if (!vida.signal.aborted) handleSnapshot(page);
        })
        .catch((error) => {
          if (!vida.signal.aborted) console.error(`[sesiones] could not reconcile ${host}`, error);
        })
        .finally(() => {
          reconciling = false;
        });
    };
    const connect = () => { let client;
      try { client = getPaseoClient(serverId); }
      catch (error) {
        if (!vida.signal.aborted) { console.error(`[sesiones] could not reach ${host}`, error); retrySubscription = setTimeout(connect, 2000); }
        return;
      }
      void client.agents
      .list({ ...options, subscribe: {}, page: { limit: 200 } })
      .then((result) => {
        if (vida.signal.aborted) {
          void result.subscription.release().catch(() => {});
          return;
        }
        owned = result.subscription;
        const bootstrap = createBootstrapDelivery(result, page => {
          handleSnapshot(page);
        });
        soltar = result.subscription.subscribe({
          snapshot: bootstrap.snapshot,
          update: (message) => {
            if (message.type !== "agent_update") return;
            const u = message.payload;
            if (u.kind === "upsert") approvalNotices.upsert(serverId, host, u.agent);
            else approvalNotices.remove(serverId, u.agentId);
            const { map, removedId } = controller.applyUpdate(
              u.kind === "upsert" ? u : { kind: "remove", agentId: u.agentId },
            );
            if (removedId) approvalNotices.remove(serverId, removedId);
            commit(map);
          },
        });
        bootstrap.finish();
      })
      .catch((error) => {
        if (!vida.signal.aborted) {
          console.error(`[sesiones] could not subscribe to ${host}`, error);
          retrySubscription = setTimeout(connect, 2000);
        }
      }); };
    connect();
    return () => {
      entry.reconcile = undefined;
      if (retrySubscription) clearTimeout(retrySubscription);
      vida.abort();
      soltar?.();
      void owned?.release().catch(() => {});
    };
    });
  }, [serverId, host, activo, entry, setDirectory]);

  useEffect(() => {
    if (activo && refresh > 0) entry.reconcile?.();
  }, [activo, refresh, entry]);

  // If a temporary workspace (such as an archiveOnFinish scheduled run) disappears from the
  // active workspace catalog while a cached session still points to it, reconcile once against
  // the daemon so missed agent_update remove events cannot leave ghost archived sessions behind.
  const missingWorkspaceSignature = useMemo(() => {
    if (!activo || !catalog.loaded) return "";
    const activeWorkspaceIds = new Set(catalog.workspaces.map(w => w.id));
    if (!hasMissingWorkspaceSession(directory.map.values(), activeWorkspaceIds)) return "";
    return [...new Set(
      [...directory.map.values()]
        .map(s => s.workspaceId)
        .filter((wid): wid is string => Boolean(wid && !activeWorkspaceIds.has(wid))),
    )].sort().join(",");
  }, [activo, catalog.loaded, catalog.workspaces, directory.map]);

  useEffect(() => {
    if (!missingWorkspaceSignature) return undefined;
    const timer = setTimeout(() => entry.reconcile?.(), 300);
    return () => clearTimeout(timer);
  }, [missingWorkspaceSignature, entry]);

  return directory.map;
}

// Archived sessions load on demand when the archived dialog opens: newest first,
// one page at a time. This keeps the active list small and fast on mobile.
function useArchivedSessions(
  serverId: string,
  host: string,
  open: boolean,
  limit: number,
): { sesiones: Map<string, Sesion>; hasMore: boolean; loading: boolean } {
  const [state, setState] = useState<{ sesiones: Map<string, Sesion>; hasMore: boolean; loading: boolean }>({ sesiones: new Map(), hasMore: false, loading: false });
  useEffect(() => {
    if (!open) return undefined;
    const vida = new AbortController();
    let alive = true;
    setState(prev => ({ ...prev, loading: true }));
    // Offline hosts surface through catalogs/notices, never through a direct agent request.
    let client;
    try { client = getPaseoClient(serverId); }
    catch (error) {
      console.error(`[sesiones] could not reach ${host} for archived sessions`, error);
      setState(prev => ({ ...prev, loading: false }));
      return undefined;
    }
    client.agents.list({
      filter: { includeArchived: true, statuses: ["closed"] },
      sort: [{ key: "updated_at", direction: "desc" }],
      page: { limit },
      signal: vida.signal,
    })
      .then(page => {
        if (!alive) return;
        const m = new Map<string, Sesion>();
        for (const { agent, project } of page.entries)
          if (agent.archivedAt && !agent.internal)
            m.set(agent.id, aSesion(agent, serverId, host, project));
        setState({ sesiones: m, hasMore: page.pageInfo.hasMore, loading: false });
      })
      .catch(error => {
        if (!alive) return;
        console.error(`[sesiones] could not load archived sessions of ${host}`, error);
        setState(prev => ({ ...prev, loading: false }));
      });
    return () => { alive = false; vida.abort(); };
  }, [serverId, host, open, limit]);
  return state;
}

const VACIO = new Map<string, Sesion>();

function Fuente({
  serverId,
  host,
  activo,
  archivesOpen,
  archiveLimit,
  onCambio,
  onCatalog,
  onArchived,
  refresh,
}: {
  serverId: string;
  host: string;
  activo: boolean;
  archivesOpen: boolean;
  archiveLimit: number;
  refresh: number;
  onCambio: (serverId: string, sesiones: Map<string, Sesion>) => void;
  onCatalog: (serverId: string, catalog: Catalog) => void;
  onArchived: (serverId: string, archived: { sesiones: Map<string, Sesion>; hasMore: boolean; loading: boolean }) => void;
}) {
  const catalog = useCatalog(serverId, activo, refresh);
  const sesiones = useSesionesDeHost(serverId, host, activo, refresh, catalog);
  const archived = useArchivedSessions(serverId, host, archivesOpen && activo, archiveLimit);
  useEffect(() => onCambio(serverId, sesiones), [serverId, sesiones, onCambio]);
  useEffect(() => onArchived(serverId, archived), [serverId, archived, onArchived]);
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
  const allSessions = useMemo(() => [...sesiones.values()], [sesiones]);
  const archive = useArchiveJobs(host.id, allSessions);
  const caidos = hosts.filter((h) => h.status !== "online");
  const [catalogs, setCatalogs] = useState<Record<string, Catalog>>({});
  const [refresh, setRefresh] = useState(0);
  const [intent, setIntent] = useState<CreationIntent | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [archivesOpen, setArchivesOpen] = useState(false);
  const onCatalog = useCallback((serverId: string, catalog: Catalog) => {
    setCatalogs((prev) =>
      prev[serverId] === catalog ? prev : { ...prev, [serverId]: catalog },
    );
  }, []);
  const [archivedByHost, setArchivedByHost] = useState<Record<string, { sesiones: Map<string, Sesion>; hasMore: boolean; loading: boolean }>>({});
  const onArchived = useCallback((serverId: string, archived: { sesiones: Map<string, Sesion>; hasMore: boolean; loading: boolean }) => {
    setArchivedByHost(prev => {
      const old = prev[serverId];
      if (old && old.sesiones === archived.sesiones && old.hasMore === archived.hasMore && old.loading === archived.loading) return prev;
      return { ...prev, [serverId]: archived };
    });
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
  const preferences = usePreferences(host.id);
  const providerPreferences = useWorkspaceDefaults(host.id);
  const [query, setQuery] = useState("");
  const values = preferences.values;
  const preferencesDisabled = preferences.invalid;
  const alternar = preferences.toggle;
  // Mobile browsers report platform=web too. Compact layouts need touch-sized controls.
  const mobile = layout.platform !== "web" || layout.compact;
  const [manage, setManage] = useState<ManageTarget | null>(null);
  const [workspaceMenu, setWorkspaceMenu] = useState<string | null>(null);
  const [revealed, setRevealed] = useState<string | null>(null);
  const [busy, setBusy] = useState<Record<string, "archive" | "delete">>({});
  const actionLocks = useRef(new Set<string>());
  const deferredDelete = sessionDeletes;
  const deletion = useSyncExternalStore(deferredDelete.subscribe, deferredDelete.getSnapshot, deferredDelete.getSnapshot);
  const deleteRpc = useRpc(deleteSession);
  const [selecting, setSelecting] = useState(false);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(() => new Set());
  const [batchRunning, setBatchRunning] = useState(false);
  const batchLock = useRef(false);
  const [batchProgress, setBatchProgress] = useState<BatchProgress | null>(null);
  const [retainedTargets, setRetainedTargets] = useState<Sesion[]>([]);
  const resetSelection = () => {
    if (batchLock.current) return;
    setSelectedKeys(new Set());
    setRetainedTargets([]);
    setBatchProgress(null);
  };
  useEffect(() => {
    // Do not erase the progress/failed targets of a confirmed batch on panel reuse.
    if (batchLock.current) return;
    setRetainedTargets([]);
    setSelecting(false);
    setSelectedKeys(new Set());
    setBatchProgress(null);
  }, [host.id, workspaceId]);
  // The SDK does not expose focused tabs. Share Sessions navigation across panel instances.
  const abierta = useSyncExternalStore(sessionSelection.subscribe, sessionSelection.getSnapshot, sessionSelection.getSnapshot);
  const sharedNavigation = useMemo(() => navigation ? {
    ...navigation,
    openAgent: (input: Parameters<NonNullable<typeof navigation>["openAgent"]>[0]) => {
      navigation.openAgent(input);
      setArchivesOpen(false);
      sessionSelection.select(input.serverId ?? host.id, input.agentId);
    },
  } : undefined, [navigation, host.id]);
  const [alcance, setAlcance] = useState<"project" | "todos">("todos");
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
    if (!s.archivedAt) {
      sharedNavigation?.openAgent({ agentId: s.id, serverId: s.serverId });
      return;
    }
    if (recuperando) return;
    setRecuperando(s.clave);
    setFallos(({ [s.clave]: _, ...resto }) => resto);
    try {
      if (s.serverId !== host.id) throw new Error(T.deleteOnHost);
      const r = await desarchivarRpc({ agentId: s.id });
      if (r.ok) sharedNavigation?.openAgent({ agentId: s.id, serverId: s.serverId });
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

  const operate = async (s: Sesion, action: "archive" | "delete", throwOnError = false) => {
    if (actionLocks.current.has(s.clave) || recuperando === s.clave) return false;
    actionLocks.current.add(s.clave);
    setBusy((prev) => ({ ...prev, [s.clave]: action }));
    setFallos(({ [s.clave]: _, ...rest }) => rest);
    try {
      if (action === "archive") {
        await archive.stage(s);
        archiveUndoStore.stage({ serverId: s.serverId, rootId: s.id, memberIds: familyIds(s, allSessions), name: s.title?.trim() || s.id.slice(0, 7) });
      } else {
        if (s.serverId !== host.id) throw new Error(T.deleteOnHost);
        const result = await deleteRpc({ agentId: s.id, serverId: s.serverId });
        if (!result.ok) throw new Error(result.error || T.actionFailed);
      }
      setRevealed(null);
      return true;
    } catch (e) {
      setFallos((prev) => ({
        ...prev,
        [s.clave]: e instanceof Error ? e.message : String(e),
      }));
      if (throwOnError) throw e;
      return false;
    } finally {
      actionLocks.current.delete(s.clave);
      setBusy(({ [s.clave]: _, ...rest }) => rest);
    }
  };

  const restoreSession = async (session: { id: string; serverId: string; archivedAt?: string | null }) => {
    if (session.serverId !== host.id) return;
    const r = await desarchivarRpc({ agentId: session.id });
    if (!r.ok) throw new Error(r.error ?? T.noRecuperada);
  };
  const archiveUndo = useSyncExternalStore(archiveUndoStore.subscribe, archiveUndoStore.getPending, archiveUndoStore.getPending);
  const undoArchive = (entry: ArchiveUndoEntry) => {
    const stored = archiveUndoStore.undo(entry);
    if (!stored) return;
    const job = archive.jobs.find(j => j.serverId === stored.serverId && j.rootId === stored.rootId)
      ?? { id: stored.rootId, serverId: stored.serverId, rootId: stored.rootId, memberIds: stored.memberIds, status: "queued" as const };
    archive.undo(job, restoreSession);
  };
  const dismissArchive = (entry: ArchiveUndoEntry) => archiveUndoStore.dismiss(entry);

  const requestDelete = (targets: readonly Sesion[]) => {
    if (batchLock.current || !canDeleteSelection(targets, host.id)) return;
    const available = targets.filter(s => !actionLocks.current.has(s.clave) && recuperando !== s.clave);
    if (!available.length) return;
    const accepted = deferredDelete.stage(available, async s => {
      if (!await operate(s, "delete", true)) throw new Error(`${s.title || s.id}: another operation is still running.`);
    });
    if (accepted) {
      setRevealed(null);
      setSelectedKeys(previous => new Set([...previous].filter(key => !available.some(s => s.clave === key))));
      setRetainedTargets([]);
      setBatchProgress(null);
    }
  };
  const displayedSessions = allSessions.filter(s => !deletion.hidden.has(s.clave) && !archive.hidden.has(s.clave));

  const fullTree = buildHierarchy(projects, workspaces, [...sesiones.values()]);
  const workspaceGroup = (projectKey:string,historical=false) => groupKey('workspaces',projectKey,historical?'historical':'active');
  const sessionGroup = (workspaceKey:string,archived=false) => groupKey('sessions',workspaceKey,archived?'archived':'active');
  const inventory:Inventory[]=[{key:groupKey('projects'),ids:fullTree.map(p=>p.key),placement:'end'}];
  for(const p of fullTree){
    for(const historical of [false,true])inventory.push({key:workspaceGroup(p.key,historical),ids:p.workspaces.filter(w=>historical?(!w.available&&!w.sessions.length):(w.available||w.sessions.length>0)).map(w=>w.key),placement:'end'});
    for(const w of p.workspaces){
      inventory.push({key:sessionGroup(w.key),ids:w.sessions.map(s=>s.clave),placement:'start'});
      inventory.push({key:sessionGroup(w.key,true),ids:w.archived.map(s=>s.clave),placement:'start'});
    }
  }
  const order=useManualOrder(host.id,inventory);
  const orderEnabled=order.ready&&!order.error&&!order.retrying&&!query.trim()&&!selecting&&!batchRunning&&!archivesOpen;
  const listRef = useRef<NativeFlatList<VisibleRow>>(null);
  const scrollRef = useRef({
    scrollTo: ({ y, animated }: { y: number; animated?: boolean }) => listRef.current?.scrollToOffset({ offset: y, animated }),
    setNativeProps: (props: Record<string, unknown>) => (listRef.current?.getNativeScrollRef() as unknown as { setNativeProps?(props: Record<string, unknown>): void } | null)?.setNativeProps?.(props),
  });
  const [mobileDragActive,setMobileDragActive]=useState(false);
  const scrollMetrics=useRef<ScrollMetrics>({offset:0,contentHeight:0,viewportHeight:0});
  const visibleTree = buildHierarchy(
    projects,
    workspaces,
    displayedSessions,
    alcance === "project"
      ? { serverId: host.id, projectId: currentWorkspace?.projectId || "" }
      : undefined,
    query,
  );
  const tree=orderItems(visibleTree,order.groups[groupKey('projects')],p=>p.key);
  const activeTree = orderItems(buildHierarchy(
    projects, workspaces, displayedSessions.filter(item => !item.archivedAt),
    alcance === "project" ? { serverId: host.id, projectId: currentWorkspace?.projectId || "" } : undefined,
    query,
  ), order.groups[groupKey('projects')], project => project.key);
  const archivedGroups = tree.flatMap(p => p.workspaces.filter(w => w.archived.length).map(w => ({ project: p, workspace: w })));
  const archivedSessions = sortArchivedSessions(
    Object.values(archivedByHost).flatMap(entry => [...entry.sesiones.values()]),
  );
  const archivedHasMore = Object.values(archivedByHost).some(entry => entry.hasMore);
  const archivedLoading = Object.values(archivedByHost).some(entry => entry.loading);
  const activeSubagents = groupSubagents(activeTree.flatMap(p => p.workspaces.flatMap(w => w.sessions)));
  const archivedSubagents = groupSubagents(archivedSessions);
  const scopedSessions = archivesOpen ? archivedSessions : tree.flatMap(p => p.workspaces.flatMap(w => w.sessions));
  const selectionRows = [...new Map([...retainedTargets, ...scopedSessions].map(s => [s.clave, s])).values()];
  const selectedSessions = selectedInScope(selectionRows, selectedKeys);
  const archiveSelection = archiveTargets(selectedSessions);
  const deletableSelection = canDeleteSelection(selectedSessions, host.id);
  // Select all follows the active or archived view, including folded active groups.
  const candidates = scopedSessions.filter(s => !busy[s.clave] && recuperando !== s.clave && hosts.some(h => h.serverId === s.serverId && h.status === "online"));
  const allSelected = candidates.length > 0 && candidates.every(s => selectedKeys.has(s.clave));
  const toggleSelection = (s: Sesion) => {
    if (batchLock.current || busy[s.clave] || recuperando === s.clave) return;
    setBatchProgress(null);
    setSelectedKeys(previous => {
      const next = new Set(previous);
      if (next.has(s.clave)) next.delete(s.clave); else next.add(s.clave);
      return next;
    });
  };
  const runBatch = async (targets: readonly Sesion[], action: "archive") => {
    if (batchLock.current || !targets.length) return;
    batchLock.current = true;
    setBatchRunning(true);
    setRetainedTargets([...targets]);
    // Expose progress for archive operations in the toolbar.
    setRevealed(null);
    setWorkspaceMenu(null);
    try {
      const result = { succeeded: [] as string[], failed: [] as string[] };
      const report = () => setBatchProgress({ total: targets.length, completed: result.succeeded.length + result.failed.length, succeeded: result.succeeded.length, failed: result.failed.length });
      report();
      // Stage every selected tree immediately. Actual archive concurrency is bounded on the daemon.
      await Promise.all(archiveBatchRoots(targets, allSessions).map(async ({ root, covered }) => {
        const ok = await operate(root, action);
        (ok ? result.succeeded : result.failed).push(...covered); report();
      }));
      setSelectedKeys(previous => {
        const next = new Set(previous);
        for (const key of result.succeeded) next.delete(key);
        return next;
      });
      setRetainedTargets(targets.filter(s => result.failed.includes(s.clave)));
    } finally {
      batchLock.current = false;
      setBatchRunning(false);
    }
  };


  const shortcutRoot=useRef<View>(null);
  const shortcutSessions=(archivesOpen
    ? archivedSessions.filter(s=>!archivedSubagents.attached.has(s.clave))
    : activeTree.flatMap(p=>sectionIsCollapsed(values.collapsed,"project:"+p.key,query)?[]:
      orderItems(p.workspaces.filter(w=>w.available||w.sessions.length>0),order.groups[workspaceGroup(p.key)],w=>w.key).flatMap(w=>
        sectionIsCollapsed(values.collapsed,"workspace:"+w.key,query)?[]:
        orderItems(w.sessions.filter(s=>!activeSubagents.attached.has(s.clave)),order.groups[sessionGroup(w.key)],s=>s.clave,"start"))))
    .slice(0,9);
  const shortcutNumbers=new Map(shortcutSessions.map((session,index)=>[session.clave,index+1]));
  const shortcut=useSessionShortcuts(shortcutRoot,layout.platform==="web"&&!intent&&!manage&&!selecting&&!batchRunning,action=>{
    if(action.kind==="scope"){resetSelection();setAlcance(action.scope);return true;}
    const session=shortcutSessions[action.index];if(!session||!navigation||busy[session.clave]||recuperando===session.clave)return false;
    setRevealed(null);void abrir(session);return true;
  });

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
        minWidth: mobile ? 44 : 28,
        minHeight: mobile ? 44 : 32,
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
        borderRadius: 0,
        paddingVertical: mobile ? 2 : 1,
        paddingLeft: 9,
        paddingRight: 8,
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
        overflow: "hidden" as const,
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

  const fila = (s: Sesion, group:string) => {
    const e = estado(s);
    const c = colorDe(e, theme);
    const nombre = s.title?.trim() || s.id.slice(0, 7);
    const archivada = e === "archivada";
    const marcada = abierta === s.clave;
    const enCurso = recuperando === s.clave;
    const pending = busy[s.clave];
    const fallo = fallos[s.clave];
    const subagents = (archivada ? archivedSubagents : activeSubagents).children.get(s.clave) ?? [];
    return (
      <SortableRow shortcutHints={!mobile} shortcutNumber={shortcutNumbers.get(s.clave)} showShortcutHints={shortcut.metaDown} key={s.clave} group={group} id={s.clave} name={nombre} mobile={mobile} theme={theme} status={{label:T.estado[e],color:c,background:tinte(c,"26")}} enabled={Boolean(orderEnabled&&!pending&&!enCurso&&!revealed)}>
      <SwipeableSession
        key={s.clave}
        theme={theme}
        mobile={mobile}
        open={revealed === s.clave}
        disabled={selecting || batchRunning || Boolean(pending) || enCurso}
        canDelete={s.serverId === host.id}
        archived={archivada}
        name={nombre}
        onOpenChange={(open) =>
          setRevealed((current) =>
            open ? s.clave : current === s.clave ? null : current,
          )
        }
        onRename={() => setManage({kind:"session",id:s.id,serverId:s.serverId,name:nombre})}
        onArchive={() => void operate(s, "archive")}
        onDelete={() => requestDelete([s])}
      >
        <View
          style={[
            st.fila,
            {
              borderLeftColor: c,
              backgroundColor: (selecting ? selectedKeys.has(s.clave) : marcada)
                ? theme.colors.surface1
                : tinte(c, archivada ? "00" : "14"),
              opacity: archivada && !enCurso ? 0.6 : 1,
            },
            marcada
              ? {
                  borderWidth: 1,
                  borderLeftWidth: 3,
                  borderColor: theme.colors.foreground,
                  borderLeftColor: theme.colors.foreground,
                }
              : null,
          ]}
        >
          <Pressable
            accessibilityRole={selecting ? "checkbox" : "button"}
            accessibilityState={selecting ? { checked: selectedKeys.has(s.clave) } : undefined}
            accessibilityLabel={selecting ? T.selectSession(nombre) : T.abrirSesion(nombre, T.estado[e])}
            accessibilityHint={selecting ? T.selectionHint : mobile ? T.swipeHint : T.desktopHint}
            accessibilityActions={selecting ? [] : [
              { name: "showActions", label: T.showActions },
            ]}
            onAccessibilityAction={(event) => {
              if (!selecting && event.nativeEvent.actionName === "showActions")
                setRevealed(s.clave);
            }}
            onLongPress={mobile && !selecting ? () => setRevealed(s.clave) : undefined}
            disabled={batchRunning || (!selecting && !navigation) || Boolean(pending) || enCurso}
            onPress={() => selecting ? toggleSelection(s) : void abrir(s)}
            style={({ pressed }) => [
              st.rowAction,
              pressed ? { backgroundColor: theme.colors.surface2 } : null,
            ]}
          >
            {selecting ? <View style={{ width: 16, height: 16, borderRadius: 3, borderWidth: 1, borderColor: theme.colors.foreground, backgroundColor: selectedKeys.has(s.clave) ? theme.colors.foreground : "transparent", alignItems: "center", justifyContent: "center" }}>
              {selectedKeys.has(s.clave) ? <Icon name="Check" size={12} color={theme.colors.surface0} /> : null}
            </View> : null}
            <View style={st.textos}>
              <View style={{flexDirection:"row",alignItems:"center",minWidth:0,gap:4}}>
                <TruncatedTitle name={nombre} testID="sessions-session-title" style={[st.titulo,{flexShrink:1,minWidth:0}]} />
            <SubagentIcons sessions={subagents} mobile={mobile} theme={theme} selectedKey={abierta}
              parentKey={s.clave}
            selectedKeys={selectedKeys} selecting={selecting} disabled={batchRunning || Boolean(pending) || enCurso || !navigation}
            onOpen={child=>{const session=sesiones.get(child.clave);if(session){if(selecting)toggleSelection(session);else void abrir(session);}}}/>
              </View>
              {fallo ? (
                <Text
                  style={[st.detalle, { color: theme.colors.statusDanger }]}
                  numberOfLines={2}
                >
                  {T.actionFailed}: {fallo}
                </Text>
              ) : null}
            </View>

            {isEmptySession(s) ? (
              <Text
                accessibilityLabel={T.noMessagesSent}
                style={[st.pildora, { color: theme.colors.foregroundMuted, borderWidth: 1, borderColor: theme.colors.border, flexShrink: 0 }]}
              >
                {T.emptySession}
              </Text>
            ) : null}
            <StatusTag
              working={e === "trabajando" && !pending && !enCurso}
              color={c}
              style={[st.pildora, { color: c, backgroundColor: tinte(c, "26") }]}
              label={pending === "archive" ? T.archiving : pending === "delete" ? T.deleting : enCurso ? T.recuperando : T.estado[e]}
            />

          </Pressable>
        </View>
      </SwipeableSession>
      </SortableRow>
    );
  };

  const iconButton = (
    label: string,
    icon: "Plus" | "Search" | "FolderPlus" | "ListChecks" | "Archive",
    onPress: () => void,
    disabled = false,
  ) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled || batchRunning}
      onPress={onPress}
      style={({ pressed }) => [
        st.action,
        { opacity: disabled || batchRunning ? 0.35 : pressed ? 0.6 : 1 },
      ]}
    >
      <Icon name={icon} size={17} color={theme.colors.foreground} />
    </Pressable>
  );
  const hierarchyStyle = hierarchyAppearance(theme.colors, mobile);
  const heading = (
    name: string,
    key: string,
    level: number,
    onAdd: (() => void) | undefined,
    disabled = false,
    sortGroup: string,
    sortId: string,
  ) => (
    <SortableRow group={sortGroup} id={sortId} name={name} mobile={mobile} theme={theme} enabled={Boolean(orderEnabled)}>
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        minWidth: 0,
      }}
    >
      <SectionToggle name={name} kind={level === 0 ? "project" : "workspace"} typeLabel={level === 0 ? T.projectType : T.workspaceType} collapsed={sectionIsCollapsed(values.collapsed, key, query)}
        disabled={preferencesDisabled || Boolean(query.trim())} mobile={mobile} theme={theme} onToggle={() => alternar(key)} />
      {onAdd
        ? iconButton(
            level === 0 ? `New workspace in ${name}` : T.newSessionIn(name),
            "Plus",
            onAdd,
            disabled || selecting,
          )
        : null}
    </View>
    </SortableRow>
  );
  const workspaceNode = (
    w: ReturnType<typeof buildHierarchy<Sesion>>[number]["workspaces"][number],
    projectKey:string,
    historical=false,
    headerOnly=false,
  ) => {
    const key = `workspace:${w.key}`;
    return (
      <View key={w.key}>
        <View style={{flexDirection:"row",alignItems:"center",minWidth:0}}><View style={{flex:1,minWidth:0}}>{heading(
          w.title || w.name,
          key,
          1,
          () => setIntent({ kind: "session", workspace: w }),
          !w.available || w.serverId !== host.id,
          workspaceGroup(projectKey,historical),w.key,
        )}</View><Pressable accessibilityRole="button" accessibilityLabel={`Actions for ${w.title || w.name}`} disabled={selecting || batchRunning || !w.available || w.serverId !== host.id} onPress={()=>setWorkspaceMenu(workspaceMenu===w.key?null:w.key)} style={{padding:8,minWidth:mobile?44:32,minHeight:mobile?44:32,alignItems:"center",justifyContent:"center"}}><Icon name="MoreHorizontal" size={16} color={theme.colors.foregroundMuted}/></Pressable></View>
        {workspaceMenu===w.key ? <View accessibilityRole="menu" style={{marginLeft:20,borderWidth:1,borderColor:theme.colors.border,borderRadius:10,padding:4,backgroundColor:theme.colors.surface2}}>{["Rename","Delete"].map((label,i)=><Pressable key={label} accessibilityRole="menuitem" onPress={()=>{setWorkspaceMenu(null);setManage({kind:"workspace",id:w.id,serverId:w.serverId,name:w.title||w.name,deleting:Boolean(i)});}} style={{minHeight:32,paddingHorizontal:10,flexDirection:"row",alignItems:"center",gap:8}}><Icon name={i?"Trash2":"Pencil"} size={16} color={i?theme.colors.statusDanger:theme.colors.foregroundMuted}/><Text style={{fontSize:13,color:i?theme.colors.statusDanger:theme.colors.foreground}}>{label}</Text></Pressable>)}</View>:null}
        {headerOnly || sectionIsCollapsed(values.collapsed, key, query) ? null : (
          <View style={{ marginLeft: 20, gap: mobile ? 4 : 2 }}>
            {orderItems(w.sessions.filter(s=>!activeSubagents.attached.has(s.clave)),order.groups[sessionGroup(w.key)],s=>s.clave,'start').map(s=>fila(s,sessionGroup(w.key)))}
            {!w.sessions.length ? (
              <Text style={st.vacio}>{T.ninguna}</Text>
            ) : null}

          </View>
        )}
      </View>
    );
  };

  type ProjectNode = typeof activeTree[number];
  type WorkspaceNode = ProjectNode["workspaces"][number];
  type VisibleRow = { key: string } & (
    { kind: "project"; project: ProjectNode } |
    { kind: "workspace"; workspace: WorkspaceNode; projectKey: string } |
    { kind: "session"; session: Sesion; group: string } |
    { kind: "empty" }
  );
  const virtualRows: VisibleRow[] = [];
  for (const project of activeTree) {
    virtualRows.push({ kind: "project", key: `project:${project.key}`, project });
    if (sectionIsCollapsed(values.collapsed, `project:${project.key}`, query)) continue;
    for (const w of orderItems(project.workspaces.filter(w => w.available || w.sessions.length > 0), order.groups[workspaceGroup(project.key)], w => w.key)) {
      virtualRows.push({ kind: "workspace", key: `workspace:${w.key}`, workspace: w, projectKey: project.key });
      if (sectionIsCollapsed(values.collapsed, `workspace:${w.key}`, query)) continue;
      for (const s of orderItems(w.sessions.filter(s => !activeSubagents.attached.has(s.clave)), order.groups[sessionGroup(w.key)], s => s.clave, "start"))
        virtualRows.push({ kind: "session", key: s.clave, session: s, group: sessionGroup(w.key) });
      if (!w.sessions.length) virtualRows.push({ kind: "empty", key: `empty:${w.key}` });
    }
  }
  const [archiveVisibleCount, setArchiveVisibleCount] = useState(20);
  const visibleArchived = archivedSessions.slice(0, archiveVisibleCount);
  const archivedRows: { key: string; session: Sesion; group: string }[] =
    visibleArchived.map(session => ({ key: session.clave, session, group: "archived-flat" }));
  const renderVirtualRow = ({ item }: { item: VisibleRow }) => {
    if (item.kind === "project") {
      const project = item.project;
      return <View testID="sessions-project-group" style={hierarchyStyle.project}>{heading(`${hosts.length > 1 ? (hosts.find(h => h.serverId === project.serverId)?.label || project.serverId) + " · " : ""}${project.projectCustomName || project.projectDisplayName}`,
        item.key, 0, () => setIntent({ kind: "workspace", project }), !project.available || project.serverId !== host.id, groupKey("projects"), project.key)}</View>;
    }
    if (item.kind === "workspace") return <View testID="sessions-workspace-branch" style={hierarchyStyle.workspace}>{workspaceNode(item.workspace, item.projectKey, false, true)}</View>;
    if (item.kind === "session") return <View testID="sessions-session-branch" style={hierarchyStyle.session}>{fila(item.session, item.group)}</View>;
    return <View style={hierarchyStyle.session}><Text style={st.vacio}>{T.ninguna}</Text></View>;
  };

  const batchToolbar = (selecting ? <BatchToolbar theme={theme} count={selectedSessions.length} archiveCount={archiveSelection.length} allSelected={allSelected} hasCandidates={candidates.length > 0} canDelete={deletableSelection} running={batchRunning} progress={batchProgress}
        failures={retainedTargets.filter(s => selectedKeys.has(s.clave) && fallos[s.clave]).map(s => ({ key: s.clave, name: s.title?.trim() || s.id, error: fallos[s.clave] }))}
        onSelectAll={() => { if (!batchLock.current) { setRetainedTargets([]); setSelectedKeys(new Set(candidates.map(s => s.clave))); setBatchProgress(null); } }}
        onClear={resetSelection}
        onArchive={() => void runBatch(archiveSelection, "archive")}
        onDelete={() => requestDelete(selectedSessions)}
        onExit={() => { if (!batchLock.current) { resetSelection(); setSelecting(false); } }}
      /> : null);
  const closeArchives = () => {
    if (batchLock.current) return;
    resetSelection();
    setSelecting(false);
    setArchivesOpen(false);
    setArchiveVisibleCount(20);
    setRevealed(null);
  };

  return (
    <View ref={shortcutRoot} style={{flex:1,minWidth:0,minHeight:0}} testID="sessions-shortcut-root">
    {providerPreferences.error ? <View style={{ paddingHorizontal: 8 }}>
      <Text style={{ color: theme.colors.statusWarning, fontSize: 12 }}>{providerPreferences.invalid
        ? "Provider preferences are invalid; they have not been reset."
        : "Provider preferences are retrying automatically. Your selected provider is kept."}</Text>
      <Pressable accessibilityRole="button" onPress={() => void providerPreferences.reload()} style={{ minHeight: 44, justifyContent: "center" }}><Text style={{ color: theme.colors.foreground }}>Retry provider preferences</Text></Pressable>
    </View> : null}
    <ArchiveNotice theme={theme} jobs={archive.jobs} error={archive.error}
      onRetry={job => { const session = sesiones.get(`${job.serverId}:${job.rootId}`); if (session) void operate(session, "archive"); }}
      onDismiss={job => archive.clearFailure(job.serverId, job.rootId)} />
    {!archivesOpen ? <OrderSaveNotice theme={theme} error={order.error} retrying={order.retrying} saving={order.saving} onRetry={order.retry} /> : null}
    <SubagentOverlay theme={theme}>
    <DragProvider mobile={mobile} onScrollLockChange={setMobileDragActive} orders={order.groups} scrollRef={scrollRef} metrics={scrollMetrics} onMove={order.move} onStart={()=>{setRevealed(null);setWorkspaceMenu(null);}}>
      {!archivesOpen ? batchToolbar : null}
      <FlatList
        ref={listRef}
        data={virtualRows}
        renderItem={renderVirtualRow}
        keyExtractor={item => item.key}
        initialNumToRender={mobile ? 20 : 40}
        maxToRenderPerBatch={20}
        windowSize={11}
        onEndReachedThreshold={0.5}
        ListHeaderComponent={<View>

        <View style={{ flexDirection: "row", alignItems: "center" }}>
          <TruncatedTitle
            name={currentWorkspace?.title || currentWorkspace?.name || T.loadingWorkspace}
            testID="sessions-panel-title"
            style={{
              flex: 1,
              minWidth: 0,
              color: theme.colors.foreground,
              fontSize: 14,
              fontWeight: "600",
            }}
          />
          {iconButton(
            "New workspace in current project",
            "FolderPlus",
            () => {
              if (currentProject)
                setIntent({ kind: "workspace", project: currentProject });
            },
            !currentProject || selecting,
          )}
          {iconButton(T.archivadas, "Archive", () => {
            resetSelection();
            setSelecting(false);
            setRevealed(null);
            setWorkspaceMenu(null);
            setArchivesOpen(true);
          })}
          {iconButton(T.bulkSelect, "ListChecks", () => {
            resetSelection();
            setSelecting(value => !value);
            setRevealed(null);
            setWorkspaceMenu(null);
          }, Boolean(recuperando))}
          {iconButton("Search", "Search", () => {
            resetSelection();
            setSearchOpen((open) => !open);
            setQuery("");
          })}
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={T.newSessionIn(
            currentWorkspace?.name || T.esteWorkspace,
          )}
          disabled={!currentWorkspace || selecting || batchRunning}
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
          <Icon name="Plus" color={theme.colors.foreground} size={16} />
          <Text style={{ color: theme.colors.foreground, fontSize: 12 }}>
            {T.newSession}
          </Text>
        </Pressable>
        {hosts.map((h) => (
          <Fuente
            key={h.serverId}
            serverId={h.serverId}
            host={h.label}
            activo={h.status === "online"}
            archivesOpen={archivesOpen}
            archiveLimit={archiveVisibleCount}
            onCambio={onCambio}
            onCatalog={onCatalog}
            onArchived={onArchived}
            refresh={refresh}
          />
        ))}
        <View style={st.selector}>
          {(
            [
              ["project", T.esteProject],
              ["todos", T.todos],
            ] as const
          ).map(([valor, texto]) => {
            const activa = alcance === valor;
            return (
              <Pressable
                key={valor}
                accessibilityRole="button"
                accessibilityState={{ selected: activa }}
                disabled={batchRunning}
                onPress={() => { resetSelection(); setAlcance(valor); }}
                style={[st.opcion, !mobile ? {flexDirection:"row" as const,justifyContent:"center" as const,gap:4,paddingHorizontal:4} : null, activa ? st.opcionActiva : null]}
              >
                <Text
                  numberOfLines={1}
                  style={[st.opcionTexto, {flexShrink:1}, activa ? st.opcionTextoActiva : null]}
                >
                  {texto}
                </Text>
                {!mobile ? <Text accessibilityElementsHidden={!shortcut.metaDown}
                  accessibilityLabel={shortcut.metaDown ? (valor==="project" ? "Command Option minus" : "Command Option plus") : undefined}
                  style={{width:32,fontSize:9,color:theme.colors.foregroundMuted,opacity:shortcut.metaDown?1:0,textAlign:"center"}}>
                  {valor==="project"?"⌘⌥−":"⌘⌥+"}
                </Text> : null}
              </Pressable>
            );
          })}
        </View>
        {searchOpen ? (
          <View style={st.searchBox}>
            <TextInput
              autoFocus
              style={st.search}
              value={query}
              editable={!batchRunning}
              onChangeText={value => { resetSelection(); setQuery(value); }}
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
                disabled={batchRunning}
                onPress={() => { resetSelection(); setQuery(""); }}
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
        {!preferences.ready ? (
          <Text style={st.vacio}>{T.loadingPreferences}</Text>
        ) : null}
        {preferences.error ? (
          <View>
            <Text style={[st.vacio, { color: theme.colors.statusDanger }]}>
              {preferences.invalid ? T.preferencesError : "Preferences are being retried automatically. Your changes are kept."}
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
              <Text style={{ color: theme.colors.foreground }}>
                {T.retryPreferences}
              </Text>
            </Pressable>
          </View>
        ) : null}
        {shortcut.conflict?<Text style={[st.vacio,{color:theme.colors.statusWarning}]}>Remove Paseo’s built-in “Jump to workspace” shortcut in Settings → Keyboard shortcuts to use ⌘1–9 here.</Text>:null}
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
        </View>}
        ListFooterComponent={<View>
        {!activeTree.length ? (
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
        </View>}
        {...(mobile ? { scrollEnabled: !mobileDragActive } : {})}
        removeClippedSubviews={false}
        scrollEventThrottle={16}
        onScroll={event => { scrollMetrics.current.offset = event.nativeEvent.contentOffset.y; }}
        onContentSizeChange={(_, height) => { scrollMetrics.current.contentHeight = height; }}
        onLayout={event => { scrollMetrics.current.viewportHeight = event.nativeEvent.layout.height; }}
        style={[st.root, { minHeight: 0 }]}
        contentContainerStyle={st.content}
        keyboardShouldPersistTaps="handled"
        onScrollBeginDrag={() => setRevealed(null)}
      />
      <Modal title={T.archivadas} open={archivesOpen} onOpenChange={open => { if (!open) closeArchives(); }}>
        <Modal.Content scrollable={false} style={{ flex: 1, minHeight: 0 }} contentContainerStyle={{ flex: 1, minHeight: 0, padding: mobile ? 8 : 12, gap: 4 }}>
        <SubagentOverlay theme={theme} inSheet>
          {archivesOpen ? <OrderSaveNotice theme={theme} error={order.error} retrying={order.retrying} saving={order.saving} onRetry={order.retry} /> : null}
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "flex-end" }}>
            {iconButton(T.bulkSelect, "ListChecks", () => { resetSelection(); setSelecting(value => !value); setRevealed(null); }, Boolean(recuperando))}
          </View>
          {archivesOpen ? batchToolbar : null}
          {archivesOpen ? <UndoDeleteToast inline count={deletion.pending.length} errors={deletion.errors}
            theme={theme} onUndo={deferredDelete.undo} onClearErrors={deferredDelete.clearErrors} /> : null}
          {archivesOpen ? <FlatList data={archivedRows} keyExtractor={item => item.key}
            renderItem={({ item }) => fila(item.session, item.group)}
            style={{ flex: 1, minHeight: 0 }} keyboardShouldPersistTaps="handled"
            initialNumToRender={20} maxToRenderPerBatch={20} windowSize={11} removeClippedSubviews={false}
            ListEmptyComponent={<Text style={st.vacio}>{T.noArchived}</Text>}
            ListFooterComponent={archivedHasMore ? <Pressable
              accessibilityRole="button"
              disabled={archivedLoading}
              onPress={() => setArchiveVisibleCount(count => count + 20)}
              style={{ minHeight: 44, alignItems: "center", justifyContent: "center" }}>
              <Text style={{ color: theme.colors.foreground, fontSize: 12 }}>
                {archivedLoading ? "Loading…" : "Show more archived"}
              </Text>
            </Pressable> : null}
            onScrollBeginDrag={() => setRevealed(null)} /> : null}
        </SubagentOverlay>
        </Modal.Content>
      </Modal>
      {intent ? (
        <CreationDialog
          theme={theme}
          navigation={sharedNavigation}
          intent={intent}
          ownerServerId={host.id}
          onClose={() => setIntent(null)}
          onCreated={() => setRefresh((n) => n + 1)}
        />
      ) : null}
      {manage ? <ManageDialog key={`${manage.kind}:${manage.id}:${manage.deleting}`} target={manage} theme={theme} onClose={()=>setManage(null)} onDone={()=>setRefresh(n=>n+1)}/> : null}
      {!archivesOpen && !intent && !manage ? <ApprovalToast theme={theme} navigation={sharedNavigation}
        onlineHosts={hosts.filter(h=>h.status==="online").map(h=>h.serverId)} root={shortcutRoot}
        bottom={deletion.pending.length || deletion.errors.length ? 84 : 12} /> : null}
      {!archivesOpen ? <UndoDeleteToast count={deletion.pending.length} errors={deletion.errors}
        theme={theme} onUndo={deferredDelete.undo} onClearErrors={deferredDelete.clearErrors} /> : null}
      {!archivesOpen ? <UndoArchiveToast
        entries={archiveUndo}
        theme={theme} bottom={deletion.pending.length || deletion.errors.length ? 84 : 12}
        onUndo={entry => undoArchive(entry)} onDismiss={entry => dismissArchive(entry)} /> : null}
    </DragProvider>
    </SubagentOverlay>
    </View>
  );
}
