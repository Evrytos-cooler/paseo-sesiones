Sesiones añade al Explorer del workspace un panel con tus agentes de Paseo ordenados por lo que necesitan de ti. Los agentes se reparten en cuatro grupos plegables: Activas (un permiso pendiente, un error o un turno terminado que aún no has abierto), En progreso, En reposo y Archivadas recientes, que empieza plegado. Cada fila muestra el título del agente, el motivo por el que está en ese grupo o el nombre de su modelo, y cuánto hace de su último cambio. Al pulsar una fila se abre la pestaña del agente.

Un selector arriba muestra los agentes del workspace actual o los de todos los workspaces de todos los hosts conectados en la app, con el proyecto de cada uno y, si hay más de un host, su host. El panel se abre desde el Command Center con "Abrir panel de sesiones". La interfaz sigue el idioma del sistema y está en inglés y en español.

Al pulsar un agente archivado, el plugin lo desarchiva primero y luego abre su pestaña. Desarchivar recarga la conversación del agente sin mandarle ningún mensaje. Mientras tanto la fila dice "Recuperando", y si falla el motivo aparece debajo de la fila.

## Cómo desarchiva

La API de plugins todavía no permite desarchivar, así que la parte de servidor del plugin usa el CLI de Paseo que viene con el daemon, el paquete de npm o la copia que trae la app de escritorio. Carga una vez el módulo de conexión del CLI para hablar con el daemon local. Si eso falla, lanza `paseo agent reload` con el id del agente como subproceso. No ejecuta nada más y nunca descarga ni instala software. No hace falta configurar nada.

## Acceso a datos

El panel lee la lista de agentes (títulos, estado, modelo, proyecto, workspace y fechas) y los nombres de los modelos de los proveedores a través de la conexión que la app ya tiene con cada host. La parte de servidor solo se conecta al daemon de la misma máquina. Para ello lee la dirección del daemon, su credencial local y el identificador de cliente del CLI en la carpeta de Paseo, y crea ese identificador si no existe, igual que hace el CLI de Paseo. El plugin no envía nada a ningún otro servicio ni guarda datos propios. Lo único que cambia es el estado de archivo de un agente cuando lo pulsas.

## Limitaciones

- Lista hasta 200 agentes por host, los más recientes.
- Paseo no dice a los plugins qué pestaña está enfocada, así que la fila marcada es la última que abriste desde el panel.
- El desarchivado lo hace el daemon donde está instalado el plugin, así que puede fallar con un agente archivado de otro host.
- Si no encuentra el CLI de Paseo, desarchivar falla con "Paseo CLI not found" y el resto del panel sigue funcionando.
- La vía rápida depende del módulo de conexión interno del CLI. Si una actualización de Paseo lo cambia, el plugin pasa a `paseo agent reload`, que tarda unos 2 segundos en vez de unos 150 ms.
