# AGENTS.md — Fruty Lonch POS

Esta guía da contexto a cualquier agente de IA que trabaje en este repositorio.
**Léela primero.** Para el plan detallado, esquema de datos y pendientes revisa `docs/`.

## Qué es este proyecto

Punto de venta para **Fruty Lonch**, un restaurante + tiendita (México). Cobran el platillo
según tamaño/opciones (p. ej. guisado con 2 guarniciones), el menú cambia **cada día**
(y a veces se repite por dos días), venden a llevar en efectivo/tarjeta/transferencia,
piden **corte de caja por turno** e **impresión de tickets** (impresora aún sin modelo
confirmado).

## Arquitectura (resumen)

- **App de escritorio (Electron)** = el sistema base. Corre un servidor HTTP+WebSocket interno.
- **Servidor embebido (Express + ws)** en el proceso principal de Electron, puerto `4780`
  (configurable). Sírve API REST + las dos pantallas web + archivos estáticos.
- **3 modos de la misma app React** (se eligen por ruta):
  - `/` → POS (ventana de Electron)
  - `/menu` → menú público (plantilla editable, colores del logo)
  - `/pedidos` → lista de pedidos en tiempo real
- **Base de datos SQLite** vía `node:sqlite` integrado (cero dependencias nativas, no hay
  que compilar nada). Un archivo `fruty-pos.db` + WAL.
- **Impresora**: adaptador por capas (stub en F0, se implementa en F3). Ver `docs/PRINTER.md`.

```
Electron (processo principal: src/main)
   ├─ index.ts      → ciclo de vida + ventana POS
   ├─ server.ts     → Express + buildApp/startServer (rutas API acá o en api.ts)
   ├─ api.ts        → Router con todo el CRUD + menú diario + theme + printer
   ├─ hub.ts        → WsHub (WebSocket /ws, broadcast)
   ├─ db/           → Db wrapper (node:sqlite), SCHEMA, menú inicial real
   ├─ settings.ts   → getSettings/setSetting (IVa, colores, impresora...)
   ├─ menu-theme.ts → el diseño del menú público, fijo en el código
   └─ printer/      → PrinterService (stub)
Renderer (src/renderer) → React + Tailwind, modos por ruta (App.tsx)
```

## Stack y versiones (pinneadas)

TypeScript estricto · Electron 44 · electron-vite 5 (Vite 7) · React 19 · Tailwind 4 ·
Express 5 · ws · `node:sqlite` (Node 24 dentro de Electron 44).

## Comandos

```bash
npm run dev           # electron-vite dev: ventana Electron + HMR (renderer en :5173, proxy /api y /ws → :4780)
npm run typecheck     # tsc en main+preload y en renderer
npm run build         # electron-vite build → out/{main,preload,renderer}
npm run start         # electron-vite preview (requiere build previo)
npm run server        # servidor standalone con Node puro (out/main/server.js)
npm run dist          # build + instalador de Windows (electron-builder) [fase F6]
```

Requisitos del entorno: **Node ≥ 22.12** (se usa `node:sqlite`). Archivo de config: `electron.vite.config.ts`.

## Verificación (hazlo después de cada cambio)

```bash
npm run typecheck && npm run build
```

Luego probar el servidor standalone (arranca y cierra en el mismo proceso para evitar
procesos huérfanos):

```bash
node -e "const { startServer } = require('./out/main/server.js'); const d={dataDir:'/tmp/fruty-test',staticDir:require('path').join(process.cwd(),'out/renderer')}; startServer(d,4970).then(async s=>{const r=await fetch('http://127.0.0.1:'+s.port+'/api/health'); console.log(await r.json()); s.server.close()})"
```

**OJO:** el proceso principal de Electron requiere pantalla; si el entorno es headless
verifica con `npm run server` + `curl` o el fragmento de arriba, no con `npm run dev`.

## Convenciones

- **UI en español** (los tickets también). Moneda MXN, IVA 16% configurable.
- El renderer **nunca** toca la DB: todo se hace por `fetch('/api/...')` (en dev, Vite
  proxea /api y /files a :4780; en prod, mismo origen :4780). Sin CORS.
- WebSockets: hub en `src/main/hub.ts` (`WsHub.broadcast`) → `/ws`; cliente en `shared/ws.ts`.
  `/pedidos` consume `ws`; `/menu` es solo lectura de la API. En dev la **app de escritorio no
  pasa por el proxy de Vite** para /ws: el preload (`src/preload/index.ts`, recibe
  `--fruty-port`) expone `window.fruty.port` y `dialWs()` va directo a `127.0.0.1:<puerto>`;
  sin eso el proxy suelta `write EPIPE` / `read ECONNRESET` en la terminal cada reinicio.
  En navegador (sin preload) `dialWs()` usa el mismo origen.
- **Caja 2 = cliente (F8b)**: `src/main/client-mode.ts` resuelve la dirección del servidor en este
  orden: `--server=`, `FRUTY_SERVER_URL`, archivo `fruty-server.json` en el userData. Si hay
  dirección, la app **no** arranca servidor propio: carga `http://<caja1>/` (el renderer lo sirve
  la Caja 1, así que `/api` y `/ws` son del mismo origen y no hay CORS ni doble base). Sin
  dirección arranca como siempre (Caja 1). `scripts/configurar-cliente.cjs <ip>` escribe el
  archivo; `node scripts/configurar-cliente.cjs servidor` lo borra (o, mejor, elegir "Soy la Caja 1"
  en el asistente de la primera vez, que además borra `caja.json`).
  Si la carga falla, `did-fail-load` muestra una pantalla local con un enlace "Reintentar"
  (mientras tanto no se cobra nada): el enlace navega a la dirección del servidor, así que
  funciona aunque la app se haya quedado en un `data:` URL (con `location.reload()` no
  serviría, porque solo recargaría esa pantalla local). Con la app abierta pero el servidor caído,
  `shared/connection.ts` (alimentado por el `/api/health` cada 5 s de `POSApp`) deshabilita el
  botón de cobrar y avisa; al volver el servidor se rehabilita solo.
  OJO: el `FRUTY_DATA_DIR` solo mueve la base del **servidor**; el `localStorage` de la app
  (caja elegida) vive en el userData de Electron, igual que `caja.json`.
  OJO también: el userData se llama `fruty-lonch-pos` **solo si se arranca con el package.json**
  (`electron .`, `npm run dev`, o la app instalada). Lanzando el binario con un archivo suelto
  (`electron out/main/index.js`) Electron no lee el `name` y usa `.../.config/Electron` — las
  pruebas de integración deben lanzarse como `electron .`.
- **Impresora**: es del **servidor** (Caja 1). En modo cliente el ticket de la Caja 2 se imprime
  en la impresora configurada en la Caja 1; si se quiere una por caja falta el enrutado por
  impresora (ver `docs/TODO.md`, F7/F8).
- **Cajas y personas (F8a)**: cada equipo manda su nombre de caja en la cabecera
  `x-fruty-terminal` (`registerOf()` en `api.ts` la resuelve contra la tabla `terminals`; si el
  nombre no existe, el pedido se guarda sin cajón en vez de rechazar la venta). El nombre viene
  del preload (`--fruty-caja`, leída de `caja.json`) y en el navegador cae a
  `localStorage['fruty.caja']`; `shared/caja.ts` es el único lugar que lo resuelve. Si la caja no
  está dada de alta, `POSApp` la registra sola (la API no exige administrador).
- **Sin login ni PIN (decisión del cliente)**: no hay pantalla de inicio de sesión, ni PIN para
  cobrar, abrir/cerrar turno ni imprimir. Tampoco hay "usuarios administradores": cualquiera con
  la app abierta puede modificar cajas, personal, precios, menú y turnos. Eso es lo que pidió el
  dueño. Se quitó `requireAdmin()` de `api.ts` y también las rutas de personal
  (`GET/POST/PUT/DELETE /api/users`) y el login del POS (`POST/GET /api/auth/session`): la tabla
  `users` y `hashPin()` siguen en el esquema, pero **nadie las lee**. Lo que sí sigue vivo es el
  **PIN de completado**: `POST /api/auth/login` lo pide y su token es lo único que acepta
  `POST /api/orders/:id/complete`, para que en la red local cualquiera no marque pedidos como
  surtidos. Se guarda **con hash** en el setting `orders_complete_pin_hash` (`sal:hashPin(pin)`),
  nunca en claro, y `getSettings()` **nunca lo devuelve**: solo un booleano
  `orders_complete_pin_set`. Antes vivía en claro en `orders_complete_pin` y se filtraba entero
  por `GET /api/settings`; `migrateCompletePin()` (`db/index.ts`) lo convierte al abrir la base (y
  borra las llaves muertas `operator_pin` y `tunnel`). `PUT /api/settings` trata ese campo aparte
  (`setCompletePin`): cadena vacía = no tocar, `null` = quitar, texto = cambiar.
- **Primera vez: "¿qué caja eres?" (F8b)**: antes de levantar el servidor, `index.ts` revisa
  `caja.json` en el `userData` de Electron. Si no existe, muestra una ventana local
  (`data:` URL, sin servidor, generada en `first-run.ts`) con las dos opciones:
  - **Soy la Caja 1** → borra `fruty-server.json`, escribe `caja.json`, y en el mismo proceso
    sigue con `iniciar()` (levanta el servidor y abre el POS).
  - **Soy la Caja 2** → normaliza y guarda la dirección, escribe `caja.json` y hace
    `app.relaunch()` para que el arranque normal entre en modo cliente.
  La respuesta IPC sale **antes** de cerrar la ventana (250 ms) y el cambio de caja va protegido
  con la bandera `cambiandoDeCaja`: si no, el `window-all-closed` de la pantalla inicial mataba
  la app a media ejecución. Cualquier error al arrancar sale en una ventana con el mensaje
  (`mostrarFatal`) en vez de morirse en silencio.
  Si ya hay `fruty-server.json` (la laptop a la que se le puso el archivo a mano), la Caja 2 viene
  preseleccionada con esa dirección. El archivo se lee tolerando el **BOM** que mete Windows
  PowerShell 5.1 con `Set-Content -Encoding UTF8`: sin eso la app se quedaba en modo servidor
  con otra base de datos, sin avisar.
- **Corte compartido**: las dos cajas usan **un solo turno, fondo de efectivo y corte**
  (`GET /api/reports/cash-cut` agrupa por `shift_id`, no por caja). `orders.register_id` sigue
  existiendo para saber quién cobró qué, pero no seedes el corte por caja (F8c queda descartada).
- **Impresión de tickets**: si la impresora falla, el pedido queda con `printed_at = null` y en
  Pedidos sale el botón **"Ticket sin imprimir · imprimir"** (un POST normal, no una
  reimpresión) para reintentarlo; solo cuando sale bien se marca como impreso.
  `orders.printed_at`/`print_count` hacen la impresión idempotente.
  `POST /api/orders/:id/print` responde **409** si el ticket ya salió, salvo que se mande
  `{ reprint: true }` (imprime con banner `*** REIMPRESIÓN ***`). Si la impresora falla
  (`ok: false`) NO se marca como impreso, para poder reintentar.
- **Licencia (suscripción mensual)**: el POS se cobra por mes. La licencia vive en la base de
  **caja 1** (fila única de la tabla `license`, `id = 1`) y la etapa se **calcula** contra la fecha
  de hoy, así que nadie cambia un estado a mano: hay cuatro (`src/main/license.ts`) — `activa`
  (silencio), `cortesia` (7 días de aviso siempre visible, se sigue vendiendo), `una_caja` (solo
  cobra la caja principal, la otra recibe 402) y `bloqueada` (la apaga el dueño desde su laptop con
  `PUT /api/license/lock` + la llave de administración, que se instala sola con el primer código
  `--llave-admin`). Lo único que se corta es la **venta** (`vendeEstaCaja()` en `api.ts`, sobre
  `POST /orders` y el pago a proveedores): ver e imprimir pedidos, completar, entregar, **abrir y
  cerrar turno y el corte de caja** siguen funcionando SIEMPRE, porque si no el turno se queda
  abierto y el dinero no cuadra. Ojo: al agregar algo que mueva dinero hay que decidir a mano si pasa
  por `vendeEstaCaja()`. El aviso sale en POS, cocina y Ajustes (`LicenciaAviso`); en `/menu` **no**,
  esa pantalla es de cara al cliente. Los códigos se firman con **Ed25519** y la app solo trae la
  llave pública (`license-public-key.ts`): el restaurante no puede fabricar uno ni alargar la
  licencia. La privada está FUERA del repo, en `~/fruty-licencias/llave-privada.pem` (si se pierde,
  no se pueden volver a generar códigos) y se usa con `scripts/generar-licencia.cjs`. El bloqueo remoto es por **Tailscale** (nada de puertos
abiertos a internet): `scripts/licencia-remota.cjs [--bloquear|--desbloquear]` busca la caja en
`tailscale status`, usa la llave de `~/fruty-licencias/llave-admin.txt` (se guarda sola al generar el
primer código con `--llave-admin`) y con `--servidor http://IP:4780` se le dice a mano a dónde
conectarse si no hay Tailscale. OJO: el
  cuerpo del código es base64 **sensible a mayúsculas**, así que al pegarlo solo se quitan los
  espacios, nunca pasar todo a mayúsculas. Detalle completo en `docs/LICENCIA.md`.
- **Folios**: `MAX(order_number)+1` se calcula **dentro** de la transacción de creación (node:sqlite
  es síncrono, así que dos cajas no pueden sacar el mismo folio) y `order_number` es `UNIQUE` como
  segunda barrera. `PRAGMA busy_timeout = 5000` hace que las escrituras esperen en vez de tirar
  `SQLITE_BUSY`.
- Las columnas nuevas de `orders` se agregan en `migrate()`, **nunca** en el `SCHEMA`: un
  `CREATE INDEX` sobre una columna que todavía no existe rompe la apertura de cualquier base ya
  instalada.
- **No se añaden comentarios al código** salvo que se pidan; el contexto vive en `docs/`.
- Mantener `strict` TS, sin `any` innecesarios. No meter dependencias que requieran
  **compilación nativa** (gcc/g++ no está disponible; por eso `node:sqlite`).
- `node:sqlite` API: `get/all/run/exec` del wrapper `Db` en `src/main/db/index.ts`.
  Los IDs vienen como `number | bigint` → convertirlos con `Number(rows.x)`.
- **Fechas: la gente piensa en hora local, la DB guarda UTC.** `created_at`/`opened_at` son
  `toISOString()` (UTC) y el renderer manda fechas locales (`todayISO()` con el offset). Por eso
  los filtros por día **no** pueden usar `substr(created_at, 1, 10)`: en CDMX (UTC-6) desde las
  18:00 la fecha UTC ya es del día siguiente. Usar `localDayStart(dateISO, dayOffset)` de
  `api.ts` y comparar `created_at >= ? AND created_at < ?` (los defaults de fecha del server
  son `todayLocalISO()`, nunca `toISOString().slice(0,10)`).

## Mapa de rutas de la API

`GET /api/health` · `GET/PUT /api/settings` · `GET/POST /api/terminals` + `PUT/DELETE
/api/terminals/:id` · `GET /api/license` + `POST /api/license/activate` + `PUT /api/license/lock` ·
`POST /api/auth/login` (PIN de completado)
`GET /api/categories` + `POST` + `PUT/DELETE
/api/categories/:id` + `PUT /api/categories/reorder` (antes de `:id`) · `GET /api/products`
+ `POST` + `PUT/DELETE /api/products/:id` + `POST /api/products/:id/photo` · `GET /api/option-groups` + `POST` +
`PUT/DELETE /api/option-groups/:id` · `GET /api/daily-menu?date=&todays=&all=&active=1` ·
`POST /api/daily-menu/upsert|remove|copy|fill|clear` · `GET /api/orders?date=&status=` + `POST`
+ `POST /api/orders/:id/cancel` + `POST /api/orders/:id/complete` + `POST /api/orders/:id/deliver` +
`POST /api/orders/:id/print` ·
`GET /api/theme` · `POST /api/auth/login` · `GET|POST /api/shifts...` ·
`GET/POST /api/employee-incidents` + `GET /api/employee-incidents/current` +
`POST /api/employee-incidents/export` (incidencias semanales de personal) ·
`GET/POST /api/suppliers` + `PUT/DELETE /api/suppliers/:id` + `GET /api/suppliers/:id/payments` +
`POST /api/suppliers/:id/pay` + `DELETE /api/supplier-payments/:id` ·
`GET /api/reports/summary|cash-cut` · `POST /api/printer/test` · `GET /api/info` · `/ws`

Archivos subidos (fotos de platillos, guardadas en `dataDir/uploads`): se sirven por
`GET /files/...` (ruta estática en `server.ts`, antes del catch-all SPA). Las fotos llegan
como **data-URL base64 en JSON**, por eso `express.json({ limit: '8mb' })`: con el límite
default (100 kB) el body-parser cortaba con 413 antes de validar los 4 MB de la ruta.

Respuestas estandarizadas: `{ ok: true, data }` o `{ ok: false, error }`.
Rutas con parámetro (`:id`) nunca deben definirse antes que una fija tipo `reorder`
(Express resuelve en orden de registro).

## Dónde está cada cosa

| Área            | Archivo(s)                                              |
|-----------------|---------------------------------------------------------|
| Servidor/API    | `src/main/server.ts`, `src/main/api.ts`                 |
| WebSocket       | `src/main/hub.ts`                                       |
| DB (wrappper)   | `src/main/db/index.ts` (SCHEMA aquí)                    |
| Menú inicial    | `src/main/db/seed.ts`                                   |
| Config app      | `src/main/settings.ts`                                  |
| Diseño del menú | `src/main/menu-theme.ts` |
| Impresora       | `src/main/printer/index.ts`                             |
| POS             | `src/renderer/src/pos/POSApp.tsx`                       |
| Pedidos (caja)  | `src/renderer/src/pos/orders/OrdersScreen.tsx`         |
| Proveedores     | `src/renderer/src/pos/suppliers/SuppliersScreen.tsx`    |
| Incidencias de personal | `src/renderer/src/pos/shifts/ShiftScreen.tsx`, `src/main/api.ts` |
| Licencia (API)  | `src/main/license.ts`, `src/main/api.ts` (`/api/license*`) |
| Aviso licencia  | `src/renderer/src/pos/components/LicenciaAviso.tsx` + `shared/licencia.ts` |
| Catálogo        | `src/renderer/src/pos/catalog/CatalogScreen.tsx`        |
| Menú del día    | `src/renderer/src/pos/menu/MenuScreen.tsx`              |
| Modal genérico  | `src/renderer/src/pos/components/Modal.tsx`             |
| Menú público    | `src/renderer/src/menu-display/MenuDisplay.tsx`         |
| Pedidos (cocina monitor) | `src/renderer/src/orders-display/OrdersDisplay.tsx` |
| Completado (cocina)      | `src/renderer/src/orders-display/CompleterScreen.tsx` |
| Tipos/formatos  | `src/renderer/src/shared/*`                             |
| Accesibilidad   | `src/renderer/src/shared/accesibilidad.ts` + bloque final de `styles.css` |

## Estado actual

F0, F1 y F1b completas (cimientos + catálogo + menú diario + fotos/slides del menú público).

El seed ya no es de demostración: una instalación nueva carga la lista de precios real (61
productos en 9 categorías; Frutas, Postres y Bebidas quedan como venta inmediata y no van a
cocina) y marca hoy y mañana el menú del día con los platillos cocinados, para poder vender desde
el primer arranque. En bases ya existentes no cambia nada: el seed solo corre con `categories` vacía.
**Lo que no está en el menú del día no es pedido**: papas, tiendita, hielo, bebidas (categorías con
`is_daily_menu = 0` o la categoría `Bebidas`) se pagan y se entregan en el acto: el pedido nace
`entregado` con `delivered_by = 'inmediato'` y no sale en ninguna pantalla de cocina. La regla está
solo en `orderNeedsKitchen()` (`api.ts`) y el resumen del pedido trae `kitchen: boolean`.

**Estados de pedido**: `pendiente` → `completado` (cocina, `/completar` con PIN) → `entregado`
(caja, pestaña Pedidos del POS). Solo `entregado` desaparece de `/pedidos`; el dinero cuenta en los
tres (`PAID_STATUSES`). `/pedidos` muestra solo folio, hora, estado y notas. La migración de los
estados viejos está en `migrate()` de `src/main/db/index.ts`.

**F2 (venta/carrito/cobro) completa**: al crear un pedido la API valida opciones
(`min/max_select`, `is_required`, grupos que pertenezcan al platillo), calcula
subtotal/IVA/total desde el snapshot (`daily_menu.price_override` si existe), exige que
los pagos `cash/card/transfer` cubran el total (±0.005), asigna `order_number`
correlativo y `shift_id` si hay turno abierto, y emite `order_created` por WS. El POS
usa `SaleScreen.tsx` (carrito, modal de opciones, notas) + `PaymentModal.tsx` (cobro
mezclado con billetes y cambio). La cancelación de un pedido cobrado lo pasa a
`cancelled` con registro en `activity_log`.

Además existe el método de pago **`nota`** (personal del comedor / empleados del
aeropuerto): precio fijo (`nota_amount`, default 80) sin importar lo consumido, es el
único método del pedido, el monto lo impone el servidor, `subtotal/iva/total` se derivan
del precio fijo, `received` = 0, no entra al efectivo esperado del corte y su ticket se
imprime sin platillos ni importes (solo encabezado, folio, fecha y pie). Se documentó en
`docs/TODO.md` (F2b) y `docs/DATA_MODEL.md`. Siguiente: **F3** — ver `docs/TODO.md`.

El menú público (`/menu`) soporta tres modos por el setting `menu_display_mode`
(`list`, `slides`, `auto`; configurable en el POS, panel "Pantallas remotas"): lista
tradicional, presentación de slides con la foto de cada platillo, o cambio automático
entre ambas. Las fotos son archivos locales (no internet): se suben desde Catálogo
(pestaña Platillos → editar) y se sirven vía `/files`. En dev, Vite proxea `/files` a
`:4780`. Es una decisión pendiente del cliente conservar ambos modos o solo uno.

**Red local / internet**: habrá internet, pero **solo para los equipos del negocio**
(pantallas del menú y el sistema POS). El menú lo sirve la PC de caja por la red local
(`/menu`), así que funciona incluso si el internet se cae; las pantallas del menú solo
necesitan estar en la misma red que la PC.

**Ya NO se va a publicar el menú en internet**: el cliente lo confirmó (no quiere que los
clientes lo consulten desde su celular con datos móviles, ni WiFi/QR para clientes). El 4780
nunca se expone a internet y **no hay un segundo puerto**: todo vive en el 4780, que no pide
autenticación, así que abrirlo daría acceso a pedidos, ventas y turnos. Se deshecho el intento
de hacer un listener público de solo lectura (era `buildPublicApp` en `server.ts` con los
settings `public_menu_*`). Si algún día lo vuelve a pedir, esa es la forma correcta: un
listener aparte con whitelist de GET, 405 en escrituras y sin `WsHub`, apuntando el router o
un túnel a ese puerto y nunca al 4780.

- **Accesibilidad (letra y botones)**: el cliente pidió letra y botones "un poco más grandes".
  Son dos settings, `ui_font_scale` y `ui_button_scale`, que se eligen en Ajustes → tarjeta
  "Letra y botones". La letra va 1 = Normal, 1.15 = Grande, 1.3 = Muy grande; **los botones van
  más arriba: 1, 1.25 y 1.5** (`NIVELES_BOTONES`), porque `--ui-fs` ya agranda todo lo que está
  en rem y sin más recorrido el botón "no se nota" (de fábrica 1.1 de letra y 1.15 de botones).
  Se aplican con dos variables CSS: `--ui-fs` multiplica la letra (`html { font-size: calc(16px *
  var(--ui-fs)) }` arrastra todo lo derivado) y `--ui-botones` agranda los botones táctiles
  (`.pos-tab`, `.pos-dish`, `.pos-pay`, `.pos-method`, `.pos-bill`, `.pos-qty`, `.fr-btn`,
  `.cmp-done`, `.fr-qty`, la foto/letra de `.pos-dish`, más una altura mínima de 2.75rem en los
  botones grandes de Tailwind y, dentro de `.pos-venta` (la pantalla de venta, la que se toca con
  el dedo), un alto mínimo de **2.9rem en cualquier botón** salvo los `+`/`−` de la cuenta).
  OJO con el nombre de la variable: es `--ui-botones` en el CSS **y** en
  `shared/accesibilidad.ts` (se rompió una vez por escribir `--ui-btn` en el JS: la letra sí
  aplicaba y los botones no, porque la variable que se escribía nadie la leía). El bloque va al
  final de `src/renderer/src/styles.css` y los valores por defecto están en `:root`, para que la
  app ya se vea grande aunque el servidor no responda. `shared/accesibilidad.ts` los sobrescribe desde `/api/settings` (una vez por carga,
  con `aplicarEscalaGuardada()`, llamada desde `POSApp`, `MenuDisplay`, `OrdersDisplay` y
  `CompleterScreen`): como viven en el servidor, el cambio llega a **las dos cajas y a las
  pantallas de cocina**, y es global, no por pantalla.


**El menú NO se diseña desde el POS**: el cliente prefiere el diseño ya hecho y no piensa
cambiarlo ni por festividades, así que se borró el personalizador (`MenuCustomizer.tsx` y su
pestaña), `PUT /api/theme`, las plantillas (`templates/menu/*`, `themes.ts`,
`ensureDefaultTheme`, `templatesDir` en `ServerDirs`) y los settings `colors`, `menu_template`
y `menu_hero_image*`. Ahora `GET /api/theme` (api.ts) devuelve solo lo fijo de
`src/main/menu-theme.ts` más `brand.name`/`brand.slogan`: **diseño = código**. Para cambiar un
color se edita ese archivo y ya. Ojo: `menu_display_mode` (lista/slides/auto) sí sigue en
Ajustes, porque es cómo se ve el menú, no su diseño.
