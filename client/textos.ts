// Textos del panel en inglés y español. Se elige por el idioma del sistema: el del navegador en la
// app de escritorio y la web, y el de Intl donde no hay navigator (móvil). Cualquier otro idioma
// cae en inglés. Las traducciones nativas de Paseo llegan en la 0.13; mientras la estable sea la
// 0.12, así funciona en las dos.

export type Idioma = "en" | "es";

const en = {
  titulo: "Sessions",
  search: "Search sessions, directories or models",
  clearSearch: "Clear search",
  noMatches: "No matching sessions",
  pin: (name: string) => `Pin ${name}`,
  unpin: (name: string) => `Unpin ${name}`,
  pendingCount: (n: number) => `${n} pending`,
  loadingPreferences: "Loading saved pins and collapsed groups...",
  preferencesError: "Preferences could not be loaded or saved. Reload and try again.",
  retryPreferences: "Reload preferences",
  sincronizandoPaneles: "Adding Sessions to all workspaces…",
  errorSincronizacion: "Some panels could not be added. Reopen Sessions to retry.",
  panelesSincronizados: (n: number) => `Sessions is available in all ${n} workspaces` ,
  abrirPanel: "Open sessions panel",
  esteWorkspace: "This workspace",
  todos: "All",
  activas: "Needs attention",
  enProgreso: "In progress",
  enReposo: "Idle",
  archivadas: "Recently archived",
  nadaPendiente: "Nothing pending",
  ninguna: "None",
  sinConexion: "Offline",
  estado: {
    trabajando: "Working",
    permiso: "Permission",
    error: "Error",
    listo: "Done",
    reposo: "Idle",
    archivada: "Archived",
  },
  recuperando: "Restoring",
  permisoPendiente: "Permission pending",
  permisosPendientes: (n: number) => `${n} permissions pending`,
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
  search: "Buscar sesiones, directorios o modelos",
  clearSearch: "Borrar búsqueda",
  noMatches: "No hay sesiones coincidentes",
  pin: (name: string) => `Fijar ${name}`,
  unpin: (name: string) => `Desfijar ${name}`,
  pendingCount: (n: number) => `${n} pendientes`,
  loadingPreferences: "Cargando sesiones fijadas y grupos plegados...",
  preferencesError: "No se pudieron cargar o guardar las preferencias. Recarga y reintenta.",
  retryPreferences: "Recargar preferencias",
  sincronizandoPaneles: "Añadiendo Sesiones a todos los workspaces…",
  errorSincronizacion: "No se pudieron añadir algunos paneles. Abre Sesiones de nuevo para reintentar.",
  panelesSincronizados: (n: number) => `Sesiones está disponible en los ${n} workspaces`,
  abrirPanel: "Abrir panel de sesiones",
  esteWorkspace: "Este workspace",
  todos: "Todos",
  activas: "Activas",
  enProgreso: "En progreso",
  enReposo: "En reposo",
  archivadas: "Archivadas recientes",
  nadaPendiente: "Nada pendiente",
  ninguna: "Ninguna",
  sinConexion: "Sin conexión",
  estado: {
    trabajando: "Trabajando",
    permiso: "Permiso",
    error: "Error",
    listo: "Listo",
    reposo: "Reposo",
    archivada: "Archivada",
  },
  recuperando: "Recuperando",
  permisoPendiente: "Permiso pendiente",
  permisosPendientes: (n: number) => `${n} permisos pendientes`,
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
