# TODO — Fruty Lonch POS (listado de trabajo)

> Cada fase termina con: `npm run typecheck && npm run build` + prueba del servidor
> (ver "Verificación" en `AGENTS.md`). Marca con `[x]` lo terminado.

## F0 — Cimientos ✅

- [x] Proyecto Electron + Vite + React + TS (estructura `src/main`, `src/renderer`, `src/preload`)
- [x] Servidor embebido Express + WebSocket en `src/main/server.ts`, puerto 4780 (configurable)
- [x] SQLite vía `node:sqlite` con esquema completo (`src/main/db/index.ts`) y datos demo (`seed.ts`)
- [x] Adaptador de impresora stub (`src/main/printer/index.ts`)
- [x] Renderer con 3 modos por ruta: `/` (POS), `/menu`, `/pedidos` ; shared api/ws/format + Tailwind 4
- [x] Ventana Electron carga el modo POS; proxy dev de Vite hacia :4780
- [x] Docs: AGENTS.md, PROJECT.md, DATA_MODEL.md, TODO.md, PRINTER.md, README
- [x] Verificado: typecheck limpio, build OK, servidor responde (health, categorías, menú con opciones, tema, static `/menu`)

## F1 — Catálogo y menú diario ✅

- [x] CRUD de **categorías** (API + pantalla) — reordenar por `sort`
- [x] CRUD de **productos** (alta/edición/baja lógica con `is_active`, precio base, descripción, imagen)
- [x] **Foto por platillo**: subida PNG/JPG/WebP (hasta 4 MB) a `dataDir/uploads` y servida por `/files/...` (local, sin internet)
- [x] CRUD de **grupos de opciones** y sus items (`min/max_select`, `is_required`, `price_delta`)
- [x] Asignar grupos de opciones a productos (`product_option_groups`)
- [x] **Editor del menú diario**: seleccionar fecha, alta/baja de productos, `price_override`
- [x] Herramientas rápidas del menú: **copiar del día anterior**, copiar de fecha arbitraria, activar todos, desactivar todos
- [x] Validar: al cambiar precio del día o catálogo, `/api/daily-menu` refleja el cambio
- [x] Verificado: typecheck limpio, build OK, prueba CRUD completa en servidor standalone (grupos+items, productos con opciones, upsert/copy/fill/clear del menú, reorder de categorías, borrado bloqueado si tiene platillos)

## F1b — Menú público con fotos y modo slides ✅

- [x] Modo **slides** en `/menu`: cada platillo en grande con foto, nombre, descripción y precio (placeholder con inicial si no hay foto); puntos de navegación
- [x] Modo **auto**: alterna automáticamente entre lista y slides (tiempos en `MenuDisplay.tsx`)
- [x] Selector de modo en el POS (panel "Pantallas remotas") → setting `menu_display_mode` (`list` | `slides` | `auto`)
- [x] Subida de foto por platillo en Catálogo (previsualización; sin internet, archivo local servido por `/files`)
- [x] Verificado en servidor: subida de foto, sirve `/files`, menú refleja `image_path`, gif rechazado, settings modo listo
- [ ] Decisión del cliente: conservar ambos modos o solo uno (usar `menu_display_mode`)
- [x] Punto corregido: en dev la foto no aparecía (Vite no reenviaba `/files`) → proxy agregado

## F2 — Venta (carrito y cobro) ✅

- [x] Pantalla de venta: botones por categoría → grid de menú diario → carrito lateral
- [x] Flujo de opciones por platillo (modal): respetar `min/max_select` e `is_required`; suma de `price_delta`
- [x] Cantidades, quitar/limpiar carrito, notas del pedido
- [x] Cobro: subtotal, IVA (settings), total; **métodos mezclados** (efectivo/tarjeta/transferencia)
- [x] Registrar venta: `orders` + `order_items` + `order_item_options` + `payments` (snapshot congelado)
- [x] Relacionar venta con el turno abierto (`shifts`) y correlativo `order_number`
- [x] Emitir eventos WebSocket: `order_created` (para `/pedidos`)
- [x] Cancelar pedido ya cobrado (reembolso: `paid` → `cancelled`, con log en `activity_log`)
- [x] Verificado en servidor: venta con opciones (snapshot+pagos mixtos), rechazos (obligatorias faltantes, exceso de max, grupo ajeno, pagos que no cubren, método inválido), cancelación y re-cancelación, filtros por estado, broadcast `order_created` por WS

## F2b — Cobro por nota (comedor) ✅

Personal que come con cargo (empleados del aeropuerto): precio fijo sin importar lo consumido.

- [x] Método de pago `nota` en `payments` (Ajustes → **Precio del cobro por nota**, default 80)
- [x] Es el único método del pedido: no se combina con efectivo/tarjeta/transferencia
- [x] El monto lo fija el servidor con `nota_amount`; `subtotal`/`iva`/`total` se derivan del
      precio fijo y `received` = 0 (nada de cambio)
- [x] No suma al efectivo esperado del corte; sí aparece en reportes por método y en el corte
- [x] Ticket impreso solo con encabezado, folio, fecha y pie (sin platillos ni importes)
- [x] Etiqueta "Nota" en pantalla de pedidos; el reporte por producto conserva el valor real
      de lo consumido
- [x] Verificado en servidor: precio default y cambiado en Ajustes, con/sin IVA, rechazo de
      nota + otro método, `received` ignorado, corte sin efectivo de las notas y ticket sin importes

## F3 — Impresora (tickets) ✅

Modelo confirmado por el cliente: **3nStar RPT006S**, térmica 80 mm, conectada a la PC por
**USB** (driver de Windows), ancho de papel 80 mm, ESC/POS.

- [x] Capa ESC/POS en `src/main/printer` (CP437 + INIT ESC@, negritas/doble altura, centrado,
  subtotal/IVA/total, pagos, "Efectivo recibido"/"Cambio", corte 1D/56/42). Transportes:
  **USB** vía driver de Windows (`webContents.print`) y **TCP** (Ethernet, puerto 9100).
- [x] Pantalla **Ajustes** (`SettingsScreen`): habilitar auto-impresión, interfaz
  USB/driver | Red, fabricante, ancho 58/80, botón **imprimir prueba** (`POST /api/printer/test`).
- [x] Auto-impresión del ticket al pagar (POST /api/orders + recibido/cambio en el ticket).
- [x] Guardado/demo en `settings.printer` (driver: `printerName`, red: `ip`/`port`).
- [x] **Razón social** (`settings.legal_name`) como primera línea del ticket, arriba del nombre
  del negocio, y **RFC** (`settings.rfc`) justo debajo; se editan en Ajustes y salen en el ticket
  normal, en el de nota y en el de prueba (en 58 mm también caben, verificado).

## F4 — Pantallas web ✅

- [x] `/menu`: el diseño quedó fijo en `src/main/menu-theme.ts`. El personalizador por fecha (banner del día, plantillas, colores) **se borró**: el cliente no lo va a usar
- [x] `/menu`: leer colores/imágenes de `settings` + `theme.json` (editable desde la app y/o a mano)
- [x] `/pedidos`: tarjetas grandes + aviso sonoro opcional
- [x] Botón en la app para ver **IP local** (la usa el dueño en la pantalla del menú; a los
      clientes NO se les da WiFi ni QR — decisión del dueño para no saturar la red)
- [x] Pantalla del menú: TV/smart TV o monitor del negocio en la misma red que la PC, abriendo `/menu` en kiosco
- [x] Validar en la pantalla real del local (sin depender del internet para mostrar el menú)

## F5 — Turnos y reportes ✅

- [x] Abrir/cerrar turno (`shifts`): nombre de cajero, efectivo inicial, cierre declarado
- [x] **Corte de caja**: total por método (cash/card/transfer), esperado vs declarado, variación, ticket
- [x] Reportes para el patrón: ventas del día/rango, por producto, por método, por turno
- [x] Bloquear ventas al no haber turno abierto
- [x] El dinero cuenta con `status IN ('paid','completed')`: que la cocina marque un pedido como
      terminado ya no lo borra del turno/corte (antes el efectivo se caía a 0 al terminarlo).
      Cancelados sí se excluyen. Métrica "Efectivo en ventas" en Turnos y ticket de corte propio
      (ventas del turno, inicial + ventas = esperado, declarado y diferencia; sin "cambio").
- [x] Incidencias de personal desde Turnos: fecha, empleado, turno laboral, falta/incidencia,
      gastos médicos, vacaciones y comentarios; ligadas al turno de caja activo y con registros
      recientes consultables. Periodos semanales martes–lunes; se exportan lunes o martes, y se
      archivan sin borrar los datos antes de iniciar el siguiente periodo.

## F5b — Proveedores y pagos a proveedores ✅

Pedido del jefe: pagar a los proveedores (Sabritas, pan, etc.) y que eso se refleje en el corte
para que las cuentas cuadren.

- [x] `suppliers`: alta/edición/baja, con contacto y notas; no se borra si ya tiene pagos
      (se da de baja), historial de pagos por proveedor
- [x] `supplier_payments`: monto, método (efectivo/tarjeta/transferencia) y concepto; exige turno
      abierto y se deshace solo mientras el turno siga abierto
- [x] El efectivo esperado del corte descuenta **solo** lo pagado en efectivo:
      `inicial + ventas efectivo − pagos a proveedores en efectivo`
- [x] Pantalla **Proveedores** en el POS: tarjetas con total pagado, botón Pagar (muestra el
      efectivo esperado antes y después), Historial (con Deshacer) y Editar
- [x] Ticket de corte: sección "Pagos a proveedores" y línea `Pagos a proveedores: -$X`
- [x] Reportes: total pagado, en efectivo, por método y por proveedor
- [x] Verificado extremo a extremo: pago sin turno, pago con `nota` (rechazado), monto 0, pago con
      tarjeta/transferencia (no mueven la caja), deshacer con turno abierto y con turno cerrado,
      proveedor con pagos no se borra, cierre con diferencia 0

## F2c — Estados del pedido y pantallas de cocina ✅

Los pidió el jefe: `pendiente → completado → entregado`.

- [x] Los tres estados en la DB (con `delivered_at`/`delivered_by`), migración automática de los
      valores viejos (`paid` → pendiente, `completed` → entregado) al abrir la base
- [x] `POST /api/orders/:id/complete` (cocina, con PIN) → `completado`;
      nuevo `POST /api/orders/:id/deliver` → `entregado`, con evento WS `order_delivered`
- [x] El money no se mueve: los tres estados cuentan igual en turno, corte y reportes
- [x] `/pedidos`: tarjeta compacta con **folio, hora, estado y notas** (sin platillos, precios ni
      pagos), todas las tarjetas en pantalla (ya no solo 3) y las completadas con etiqueta "Listo"
- [x] `/completar`: los cocineros solo ven los pendientes ( FIFO) y un contador de "listos"
- [x] Nueva pestaña **Pedidos** en el POS para que la caja marque **Entregado** de un toque; en
      tiempo real por WebSocket
- [x] Lo permanente (categorías con `is_daily_menu = 0`: papas, tiendita, hielo) **no es pedido**:
      se paga y se entrega en el acto, se guarda como `entregado` con `delivered_by = 'inmediato'`
      y no sale en `/pedidos` ni en la pestaña Pedidos. Con un platillo del menú combinado, sí pasa
      por cocina. La regla vive en `orderNeedsKitchen()` y viaja en el resumen como `kitchen`

## F6 — Pulido y entrega

- [x] UX para usuarios sin experiencia: botones grandes, confirmaciones, estados vacíos
- [x] **Respaldo automático** de `fruty-pos.db` (copia en `dataDir/backups` con fecha)
- [ ] Instalador Windows (electron-builder) + iconos + `dist` (requiere generar NSIS en Windows; AppImage Linux validado)
- [x] Manual breve del usuario (README o documento aparte para el restaurante)
- [ ] Carga del logo/colores reales del negocio (ajustar paleta por defecto)
- [ ] Prueba final en la PC del restaurante con impresora real (cuando entreguen el modelo)

## F7 — Impresora de cocina inalámbrica (pendiente)

Pedido del cliente: imprimir órdenes para los cocineros en una impresora inalámbrica ubicada en cocina.

- [ ] Confirmar compra: **3nStar RPT006W** (versión WiFi del RPT006S), 80 mm ESC/POS, USB + LAN + WiFi, alarma sonora/luminosa. Requisito: WiFi en modo estación en la misma red de la PC y puerto TCP 9100 (ya soportado por el transporte `tcp` del adaptador).
- [ ] Ticket de orden de cocina: solo productos + opciones + número de orden, caja y nota (sin precios, sin IVA)
- [ ] Impresión automática de la orden de cocina al registrar la venta (segunda impresora, distinta a la del cliente)
- [ ] Configuración de la impresora de cocina en Ajustes (IP/puerto)

## F8 — Segunda caja (pendiente)

Decisiones ya tomadas por el cliente:

- El **servidor y la base de datos viven en la Caja 1** (la PC de hoy). La Caja 2 entra como
  cliente: solo HTTP/WS contra `http://<ip-caja1>:4780`. Si la Caja 1 se apaga, la Caja 2 no
  puede cobrar (se avisa "sin servidor" y se bloquea la venta; **no** hay ventas offline).
- **Un solo turno y un solo fondo de efectivo** para las dos cajas, con un corte único. F8c
  (un turno con dos cajones) queda **descartada**.
- **Sin login ni PIN**: el dueño decidió que cualquiera con la app abierta cobra y puede
  modificar cajas, personal, precios, menú y turnos. Las tablas `users`/`sessions` y `hashPin()`
  siguen en el esquema, pero las rutas ya no las protegen.
- **Impresoras:** el cliente todavía no sabe cuáles habrá. El modelo ya pide la caja en cada
  llamada (`x-fruty-terminal`) y la imprime en el ticket, así que enrutar a una impresora por
  caja es solo configuración cuando se decida.

### F8a — Identidad, folios e impresión (hecho)

- [x] Tabla `terminals` (cajas) + `orders.register_id`; la caja viaja en la cabecera
      `x-fruty-terminal` y se imprime en el ticket.
- [x] `users` con PIN (hash scrypt + sal) y roles `admin`/`cajero` — **deprecado**: el cliente
      pidió quitar el acceso, así que no hay pantalla de login ni PIN para cobrar, turnos ni
      impresión, y `requireAdmin()` ya no protege las rutas. `npm run reset-pin` sigue ahí por si
      algún día se quiere recuperar el control.
- [x] Folio `MAX+1` **dentro** de la transacción + `PRAGMA busy_timeout = 5000` (verificado con
      30 ventas simultáneas entre dos cajas: folios únicos y sin huecos).
- [x] Impresión idempotente: `printed_at`/`print_count`, 409 si el ticket ya salió, y
      "Reimprimir" con banner `*** REIMPRESIÓN ***` en Pedidos.

### F8b — Modo cliente remoto (hecho)

- [x] `src/main/client-mode.ts`: la dirección se resuelve con `--server=`, `FRUTY_SERVER_URL` o el
      archivo `fruty-server.json`; si existe, la app no levanta servidor propio y carga la página
      que sirve la Caja 1 (todo del mismo origen: `/api` y `/ws` incluidos)
- [x] `node scripts/configurar-cliente.cjs http://<ip-caja1>:4780` deja el equipo como Caja 2;
      con `servidor` al final se deshace
- [x] Si no se puede cargar el servidor: pantalla local con botón de reintentar (no se cobra nada).
      Probado el ciclo completo: Caja 1 apagada → aviso local → se enciende → "Reintentar" → carga
- [x] Venta real desde la Caja 2 (modal de cobro, efectivo "Justo", pedido creado en el servidor de
      la Caja 1 con su caja) y reintento del ticket fallido
- [x] Con la app abierta y el servidor caído: el botón de cobrar se deshabilita solo y avisa; al
      volver el servidor se rehabilita sin reiniciar nada (`shared/connection.ts`)
- [x] Probado de punta a punta con la app cliente contra un servidor remoto: cabecera con el
      nombre de caja, Ajustes avisando de la dependencia, venta con el servidor arriba, bloqueo al
      apagarlo y reconexión automática al volverlo

- [x] Pantalla de primera vez "¿qué caja eres?" (`src/main/first-run.ts`): la app no levanta
      servidor hasta saber qué es. **Caja 1** → guarda `caja.json` y sigue en el mismo proceso;
      **Caja 2** → guarda la dirección de la Caja 1 y se reinicia sola como cliente. Si el equipo
      ya traía `fruty-server.json` a mano, la Caja 2 viene preseleccionada con esa dirección.
      Probado con 21 comprobaciones automatizadas (5 fases, incluido el reinicio propio y lectura con BOM)
- [x] La identidad de la caja ya no se elige en Ajustes: viene de `caja.json` por el preload y la
      registra sola si el servidor no la conoce

**Lo que falta para ponerlo en la Caja 2 de verdad**: instalador de Windows (F6) y probarlo en la
computadora de la otra caja con la IP fija de la Caja 1. La impresora es la de la Caja 1: si
habrá una por caja, hay que decidir el reparto.

### F8c — Un turno, dos cajones — **descartada**

El cliente pidió un solo turno, un solo fondo de efectivo y un corte único para las dos cajas
(`GET /api/reports/cash-cut` ya agrupa por `shift_id`). No hay cajones por caja. Si algún día se
necesita, el desglose por caja sale de `orders.register_id`, que ya se guarda.

## Ideas fuera de alcance (si se pidieran después)

- Inventario/stock con alertas · notas de caja abierta · propinas · facturación CFDI ·
  copias de seguridad en red/auto.