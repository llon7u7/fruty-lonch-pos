# Panel remoto de oficina

Página web para que la secretaria consulte **cortes de caja, ventas e incidencias** (para la nómina)
desde la oficina, por Tailscale, **sin acceso a la app de cobro**. Las cuentas del panel pueden
ocultar cortes de su historial y eliminar incidencias; no pueden modificar ventas ni pagos.

## Qué es y qué no es

- Corre dentro del POS de la **Caja 1** (la que guarda los datos), en un **puerto aparte: 4781**. El POS (4780) no cambia.
- El panel lee la base con una conexión de solo lectura y usa otra conexión limitada a dos acciones: ocultar un corte cerrado y eliminar una incidencia.
- Los cierres nuevos guardan una copia del corte al cerrar el turno, para que los cambios posteriores en pedidos o pagos no alteren el historial. Los turnos anteriores a esta función siguen consultándose con sus movimientos existentes.
- **Eliminar un corte solo lo oculta del panel**; conserva el turno, los pedidos y los pagos. Eliminar una incidencia sí borra ese registro de forma permanente.
- **Solo escucha en la interfaz de Tailscale** (100.64.0.0/10). No se abre en el WiFi/LAN del local. Si Tailscale aún no está activo al arrancar, reintenta cada 30 s.
- **Login propio** (usuario y contraseña con scrypt), sesión de 8 h, bloqueo de 15 min tras 5 intentos fallidos por usuario y equipo.
- No muestra ni expone: menú, precios, ajustes, licencia, impresoras ni nada de la app de cobro.
- Descarga **CSV** (Excel lo abre) de cortes, ventas e incidencias **sin archivar** la semana. Archivar sigue siendo una acción de la caja.

## Puesta en marcha

1. Copia los archivos al proyecto, aplica el cambio de `server.ts` (3 líneas) y recompila (`npm run build` / `npm run dist`). Reinicia el POS.
2. En la Caja 1 crea el usuario de la secretaria (pide la contraseña sin mostrarla, mínimo 10 caracteres):

   ```
   node scripts/panel-usuario.cjs agregar maria
   ```

   Si no encuentra la carpeta de datos, indícala con `--datos "<carpeta>"` (el POS la imprime al arrancar: «sus datos están en …»).
   Otros comandos: `lista`, `contrasena maria`, `quitar maria`. Quitar un usuario cierra sus sesiones al instante.
3. **Reinicia el POS la primera vez** que se crea un usuario (el panel arranca solo si hay al menos uno). En el registro debe aparecer `[panel-remoto] escuchando en http://100.x.y.z:4781`.
4. En la Caja 1 averigua su IP de Tailscale: `tailscale ip -4`.
5. La secretaria instala Tailscale en su PC de la oficina y entra a `http://100.x.y.z:4781` en el navegador.

Windows puede preguntar si permite conexiones entrantes la primera vez: permítelas (la interfaz de Tailscale a veces cuenta como red pública).

## Tailscale: limitar lo que ella puede alcanzar (importante)

El POS (4780) escucha en todas las interfaces, también en la de Tailscale, y no tiene login. Si la secretaria entra a tu tailnet con acceso total, podría abrir `http://100.x.y.z:4780` y usar la app de cobro completa. **Hay que restringirla con las reglas de acceso (ACL) para que solo llegue al 4781.** Ejemplo en el editor de ACL (sustituye correos e IP; con la política por defecto de «todo permitido» NO queda limitada):

```json
{
  "hosts": { "caja1": "100.x.y.z" },
  "acls": [
    { "action": "accept", "src": ["tu-correo@ejemplo.com"],  "dst": ["*:*"] },
    { "action": "accept", "src": ["secretaria@ejemplo.com"], "dst": ["caja1:4781"] }
  ]
}
```

Comprueba la sintaxis y prueba las reglas con el validador del propio editor de Tailscale (la sintaxis puede variar según tu versión de política).
Verificación sugerida: desde el PC de ella, `http://100.x.y.z:4781` debe abrir y `http://100.x.y.z:4780` **no**.

Nota de licencia: el plan Personal de Tailscale es para uso no comercial; al usarlo en un negocio conviene revisar con Tailscale qué plan corresponde.

## Configuración opcional

Archivo `panel-remoto.json` (junto a `fruty-pos.db`; lo crea el script):

| Campo | Valor por defecto | Para qué |
|---|---|---|
| `port` | `4781` | Puerto del panel |
| `host` | `"auto"` | `auto` = solo Tailscale. También puede ser una IP concreta (por ejemplo `127.0.0.1` para pruebas). `0.0.0.0` lo abriría a toda la red: no se recomienda |
| `session_hours` | `8` | Duración de la sesión (1 a 72) |

Los cambios de usuarios surten efecto al momento; los de `port`, `host` y `session_hours` piden reiniciar el POS.
El archivo guarda contraseñas con hash, nunca en claro; aun así, trátalo como privado y no lo subas a git.

## Qué muestra

- **Cortes de caja:** lista de turnos cerrados y abiertos; al elegir uno, ventas por método, efectivo esperado vs. declarado y diferencia, notas del comedor y pagos a proveedores. Se pueden ocultar los cortes cerrados.
- **Ventas:** rango de fechas (máx. 366 días): totales, por día, método, turno/cajero, producto y pagos a proveedores.
- **Incidencias:** periodos (martes a lunes), con totales de incidencias, gastos médicos y vacaciones. Se pueden eliminar incidencias; el panel no crea periodos ni archiva.

Las reglas de cálculo (pedidos que cuentan, efectivo esperado, rango de fechas locales) son las mismas de `api.ts`.
Si cambias esas reglas en `api.ts`, revisa también `src/main/remote/reader.ts`.

## Archivos

```
src/main/remote/config.ts   usuarios y configuración (panel-remoto.json)
src/main/remote/auth.ts     sesiones y bloqueo por intentos
src/main/remote/reader.ts   consultas de solo lectura
src/main/remote/csv.ts      exportación CSV (neutraliza fórmulas de Excel)
src/main/remote/ui.ts       página (HTML, CSS y JS propios, sin CDN)
src/main/remote/index.ts    servidor del panel
scripts/panel-usuario.cjs   alta/baja de usuarios
```

Cambio único a un archivo existente: `src/main/server.ts` (importa `startRemotePanel` y lo llama tras abrir el puerto 4780).
