// Textos del panel en inglés y español. Se elige por el idioma del sistema: el del navegador en la
// app de escritorio y la web, y el de Intl donde no hay navigator (móvil). Cualquier otro idioma
// cae en inglés. Las traducciones nativas de Paseo llegan en la 0.13; mientras la estable sea la
// 0.12, así funciona en las dos.

export type Idioma = "en" | "es";

const en = {
  titulo: "Sessions",
  projectType: "Project",
  workspaceType: "Workspace",
  bulkSelect: "Select sessions",
  selectAll: "Select all in this view",
  clearSelection: "Clear selection",
  selectedCount: (n: number) => `${n} selected`,
  selectSession: (name: string) => `Select ${name}`,
  batchArchive: (n: number) => `Archive (${n})`,
  batchDelete: (n: number) => `Delete (${n})`,
  confirmBatchDelete: (n: number) => `Delete ${n} sessions?`,
  batchProgress: (done: number, total: number) => `Processing ${done} / ${total}…`,
  batchResult: (ok: number, failed: number) => `${ok} succeeded, ${failed} failed${failed ? ". Failed sessions remain selected." : "."}`,
  selectionHint: "Select all includes sessions in the current view, including collapsed active groups.",
  archive: "Archive",
  delete: "Delete",
  archiveSession: (name: string) => `Archive ${name}`,
  deleteSession: (name: string) => `Delete ${name}`,
  deleteOnHost: "Open Sessions on this session's host to delete it",
  confirmDelete: "Delete session?",
  deleteWarning: "This permanently deletes the session and stops it if it is running. This cannot be undone.",
  deleting: "Deleting…",
  archiving: "Archiving…",
  actionFailed: "Action failed",
  swipeHint: "Swipe left for Archive and Delete",
  showActions: "Show session actions",
  desktopHint: "Right-click for Archive and Delete, or press Shift+F10",
  dismissMenu: "Close session menu",
  cancel: "Cancel",
  newSession: "New session",
  newSessionIn: (name: string) => `New session in ${name}`,
  loadingWorkspace: "Loading workspace…",
  sessionName: "Session name",
  sessionNamePlaceholder: "Enter a session name",
  emptySession: "Empty",
  noMessagesSent: "No messages sent",
  emptySessionHint: "Creates an empty session. No task is sent until you type a message.",
  create: "Create",
  creating: "Creating…",

  search: "Search sessions, directories or models",
  clearSearch: "Clear search",
  noMatches: "No matching sessions",
  pendingCount: (n: number) => `${n} pending`,
  loadingPreferences: "Loading saved collapsed groups...",
  preferencesError: "Preferences could not be loaded or saved. Reload and try again.",
  retryPreferences: "Reload preferences",
  sincronizandoPaneles: "Adding Sessions to all workspaces…",
  errorSincronizacion: "Some panels could not be added. Reopen Sessions to retry.",
  panelesSincronizados: (n: number) => `Sessions is available in all ${n} workspaces` ,
  abrirPanel: "Open sessions panel",
  esteWorkspace: "This workspace",
  esteProject: "This project",
  todos: "All",
  activas: "Needs attention",
  enProgreso: "In progress",
  enReposo: "Idle",
  archivadas: "Recently archived",
  noArchived: "No archived sessions in this view",
  nadaPendiente: "Nothing pending",
  ninguna: "None",
  sinConexion: "Offline",
  estado: {
    trabajando: "Working",
    permiso: "需要操作",
    error: "Error",
    listo: "Done",
    reposo: "Idle",
    archivada: "Archived",
  },
  recuperando: "Restoring",
  permisoPendiente: "需要操作",
  permisosPendientes: (n: number) => `${n} 项待操作`,
  haFallado: "Failed",
  terminadoSinRevisar: "Finished, not reviewed",
  noRecuperada: "Couldn't restore",
  abrirSesion: (nombre: string, estado: string) => `Open session ${nombre}, ${estado}`,
  plegar: (titulo: string) => `Collapse ${titulo}`,
  desplegar: (titulo: string) => `Expand ${titulo}`,
  ahora: "now",
  haceMin: (n: number) => `${n} min ago`,
  haceH: (n: number) => `${n} h ago`,
  haceD: (n: number) => `${n} d ago`,
};

export type Textos = typeof en;

const es: Textos = {
  titulo: "Sesiones",
  projectType: "Proyecto",
  workspaceType: "Espacio de trabajo",
  bulkSelect: "Seleccionar sesiones",
  selectAll: "Seleccionar todas en esta vista",
  clearSelection: "Borrar selección",
  selectedCount: (n: number) => `${n} seleccionadas`,
  selectSession: (name: string) => `Seleccionar ${name}`,
  batchArchive: (n: number) => `Archivar (${n})`,
  batchDelete: (n: number) => `Eliminar (${n})`,
  confirmBatchDelete: (n: number) => `¿Eliminar ${n} sesiones?`,
  batchProgress: (done: number, total: number) => `Procesando ${done} / ${total}…`,
  batchResult: (ok: number, failed: number) => `${ok} completadas, ${failed} fallidas${failed ? ". Las fallidas siguen seleccionadas." : "."}`,
  selectionHint: "Seleccionar todas incluye las sesiones de la vista actual, incluidos los grupos activos plegados.",
  archive: "Archivar",
  delete: "Eliminar",
  archiveSession: (name: string) => `Archivar ${name}`,
  deleteSession: (name: string) => `Eliminar ${name}`,
  deleteOnHost: "Abre Sesiones en el host de esta sesión para eliminarla",
  confirmDelete: "¿Eliminar sesión?",
  deleteWarning: "La sesión se elimina permanentemente y se detiene si está en curso. No se puede deshacer.",
  deleting: "Eliminando…",
  archiving: "Archivando…",
  actionFailed: "La acción ha fallado",
  swipeHint: "Desliza a la izquierda para archivar o eliminar",
  showActions: "Mostrar acciones de la sesión",
  desktopHint: "Clic derecho para archivar o eliminar, o pulsa Mayús+F10",
  dismissMenu: "Cerrar menú de la sesión",
  cancel: "Cancelar",
  newSession: "Nueva sesión",
  newSessionIn: (name: string) => `Nueva sesión en ${name}`,
  loadingWorkspace: "Cargando workspace…",
  sessionName: "Nombre de la sesión",
  sessionNamePlaceholder: "Escribe un nombre para la sesión",
  emptySession: "Vacía",
  noMessagesSent: "Ningún mensaje enviado",
  emptySessionHint: "Crea una sesión vacía. No se envía ninguna tarea hasta que escribas un mensaje.",
  create: "Crear",
  creating: "Creando…",

  search: "Buscar sesiones, directorios o modelos",
  clearSearch: "Borrar búsqueda",
  noMatches: "No hay sesiones coincidentes",
  pendingCount: (n: number) => `${n} pendientes`,
  loadingPreferences: "Cargando grupos plegados...",
  preferencesError: "No se pudieron cargar o guardar las preferencias. Recarga y reintenta.",
  retryPreferences: "Recargar preferencias",
  sincronizandoPaneles: "Añadiendo Sesiones a todos los workspaces…",
  errorSincronizacion: "No se pudieron añadir algunos paneles. Abre Sesiones de nuevo para reintentar.",
  panelesSincronizados: (n: number) => `Sesiones está disponible en los ${n} workspaces`,
  abrirPanel: "Abrir panel de sesiones",
  esteWorkspace: "Este workspace",
  esteProject: "Este proyecto",
  todos: "Todos",
  activas: "Activas",
  enProgreso: "En progreso",
  enReposo: "En reposo",
  archivadas: "Archivadas recientes",
  noArchived: "No hay sesiones archivadas en esta vista",
  nadaPendiente: "Nada pendiente",
  ninguna: "Ninguna",
  sinConexion: "Sin conexión",
  estado: {
    trabajando: "Trabajando",
    permiso: "Requiere acción",
    error: "Error",
    listo: "Listo",
    reposo: "Reposo",
    archivada: "Archivada",
  },
  recuperando: "Recuperando",
  permisoPendiente: "Acción requerida",
  permisosPendientes: (n: number) => `${n} acciones pendientes`,
  haFallado: "Ha fallado",
  terminadoSinRevisar: "Ha terminado, sin revisar",
  noRecuperada: "No se ha podido recuperar",
  abrirSesion: (nombre: string, estado: string) => `Abrir sesión ${nombre}, ${estado}`,
  plegar: (titulo: string) => `Plegar ${titulo}`,
  desplegar: (titulo: string) => `Desplegar ${titulo}`,
  ahora: "ahora",
  haceMin: (n: number) => `hace ${n} min`,
  haceH: (n: number) => `hace ${n} h`,
  haceD: (n: number) => `hace ${n} d`,
};

const TEXTOS: Record<Idioma, Textos> = { en, es };

type Navegador = { language?: string; languages?: readonly string[] };

// El primero de los idiomas preferidos que sea inglés o español; si ninguno lo es, inglés.
export function idiomaDelSistema(): Idioma {
  const nav = (globalThis as { navigator?: Navegador }).navigator;
  const etiquetas = [...(nav?.languages ?? []), nav?.language ?? ""];
  try {
    etiquetas.push(Intl.DateTimeFormat().resolvedOptions().locale);
  } catch {
    // Sin Intl: solo lo que diga navigator.
  }
  for (const etiqueta of etiquetas) {
    const m = /^(en|es)(?:[-_]|$)/i.exec(etiqueta);
    if (m) return m[1].toLowerCase() as Idioma;
  }
  return "en";
}

export const T: Textos = TEXTOS[idiomaDelSistema()];
