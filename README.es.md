# Sesiones para Paseo

*[English](README.md) · Español*

Plugin de [Paseo](https://paseo.sh) que añade un panel **Sesiones** con todos tus agentes ordenados
por lo que necesitan de ti. De un vistazo ves qué agente espera un permiso, cuál ha fallado, cuál ha
terminado y no lo has revisado, y cuáles siguen trabajando. Al pulsar una fila se abre su pestaña,
también si estaba archivado.

Funciona con cualquier proveedor de agentes que uses en Paseo, y sale en inglés o en español según
el idioma del sistema.

## Cómo se ve

Esquema del panel en español (los nombres de agentes y modelos son de ejemplo):

```
  [ Este workspace ]   Todos

  ▾ ACTIVAS  2
  ┃ Corregir los tests de la API                Permiso
  ┃ Permiso pendiente · hace 3 min
  ┃ Revisar el formulario de registro           Listo
  ┃ Ha terminado, sin revisar · ahora

  ▾ EN PROGRESO  1
  ┃ Migrar la base de datos                     Trabajando
  ┃ Modelo X · hace 1 min

  ▾ EN REPOSO  1
  ┃ Documentar el despliegue                    Reposo
  ┃ Modelo Y · hace 2 h

  ▸ ARCHIVADAS RECIENTES  12
```

## Instalación

Necesitas Paseo 0.12 o posterior (probado en 0.13.0-beta.1).

Desde GitHub, si tienes acceso al repositorio:

```bash
paseo plugin add https://github.com/sPablorc/paseo-sesiones.git
```

Desde una carpeta, por ejemplo tras descargar y descomprimir el ZIP:

```bash
paseo plugin add /ruta/a/paseo-sesiones
```

Al instalarlo, Paseo avisa de que el código del plugin corre sin sandbox en la máquina del daemon.
Para actualizarlo,
`paseo plugin update sesiones`. Para quitarlo, `paseo plugin remove sesiones`.

## Dónde está el panel

Abre cualquier workspace, abre el Command Center de Paseo y elige **Abrir panel de sesiones**. El
panel aparece en el Explorer del workspace con el título **Sesiones**. También se puede colocar en
el área principal del workspace.

## Cómo se usa

Arriba hay un selector:

- **Este workspace** muestra solo los agentes del workspace donde tienes abierto el panel.
- **Todos** muestra los de todos los workspaces de todos los hosts conectados en la app, con el
  host (si hay más de uno) y el proyecto de cada agente.

Los agentes se reparten en cuatro grupos, que se pliegan y despliegan pulsando su título:

| Grupo | Qué contiene |
|---|---|
| Activas | Los que esperan algo de ti: un permiso pendiente, un error o un turno terminado que aún no has abierto |
| En progreso | Los que están trabajando ahora mismo |
| En reposo | Los que no están haciendo nada ni esperan nada |
| Archivadas recientes | Los 40 agentes archivados más recientes. Empieza plegado |

Cada fila lleva el título del agente y, debajo, el motivo por el que está en ese grupo o, si no hay
motivo, el nombre de su modelo, además de cuánto hace de su último cambio. La etiqueta de la
derecha indica el estado, y el borde de la fila lo repite con los colores de estado del tema de
Paseo: el de aviso para Trabajando, el de error para Permiso y Error, el de éxito para Listo y gris
para Reposo y Archivada. El panel se actualiza solo según cambian los agentes.

Al pulsar una fila se abre la pestaña de ese agente y la fila queda marcada. Si el agente estaba
archivado, el plugin lo desarchiva primero, que recarga su conversación sin mandarle ningún mensaje,
y luego abre la pestaña. Mientras tanto la fila dice **Recuperando**, y si algo falla el motivo
aparece debajo de la fila.

Si algún host conectado está caído, se indica al final del panel.

El idioma se elige al abrir la app: el primero de tus idiomas preferidos del sistema que sea inglés
o español. Si no tienes ninguno de los dos, sale en inglés.

## Qué hace y qué no

Solo lee la lista de agentes y los nombres de los modelos de los hosts conectados. Lo único que
cambia es el estado de archivo de un agente archivado cuando lo pulsas, para poder abrirlo. No manda
mensajes a ningún agente ni toca su configuración.

## Limitaciones

- Lista hasta 200 agentes por host, los más recientes.
- Paseo no le dice al plugin qué pestaña tienes enfocada, así que la fila marcada es la última que
  abriste desde el panel, no necesariamente la que estás viendo.
- Para listar no hace falta instalar el plugin en cada host, porque usa la conexión de la app. El
  desarchivado sí lo hace el daemon donde está instalado el plugin, así que con un agente archivado
  de otro host puede fallar. En ese caso se ve el motivo debajo de la fila.
- La API de plugins de Paseo todavía no permite desarchivar, así que el plugin usa el CLI de Paseo
  que viene con el daemon, el de npm o el que trae dentro la app de escritorio. No hace falta tenerlo
  en el `PATH`. Reutiliza la conexión del CLI, así que cada desarchivado tarda unos 150 ms. Si eso
  falla, lanza `paseo agent reload`, que funciona igual pero tarda unos 2 s. Si no encuentra el CLI
  por ninguna vía, la fila dice "Paseo CLI not found" y el resto del panel funciona igual.

## Desarrollo

```bash
npm install
npm run typecheck
paseo plugin add /ruta/a/paseo-sesiones
paseo plugin reload sesiones   # tras cada cambio
paseo plugin logs sesiones
```

Estructura:

- `index.client.tsx` registra el panel y la entrada del Command Center.
- `client/sesiones.tsx` es el panel y `client/textos.ts` sus textos en inglés y español.
- `index.server.ts` y `server/desarchivar.ts` hacen el desarchivado en el daemon.
- `shared/desarchivar.ts` define la llamada entre el panel y el daemon.
