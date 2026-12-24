# Modelo de datos — Fruty Lonch POS

Motor: **SQLite** vía `node:sqlite` (integrado en Node/Electron 44). Un solo archivo
`fruty-pos.db` en `userData` (o `~/.fruty-lonch-pos` en modo standalone). Se activan
`journal_mode=WAL` y `foreign_keys=ON`.

El esquema vive en `src/main/db/index.ts` (`SCHEMA`). El menú inicial (lista de precios real) en `src/main/db/seed.ts`
(solo se siembran si la tabla `categories` está vacía).

## Diagrama de tablas

```
categories 1──* products 1──* daily_menu (sell_date, price_override)
                      └──* product_option_groups (n:m con option_groups)
                                 option_groups 1──* option_group_items (name, price_delta)

shifts 1──* orders 1──* order_items 1──* order_item_options
                  └──* payments (method: cash|card|transfer|nota)
      └──* employee_incidents *──1 employee_incident_periods

terminals (cajas) 1──* orders          users (personal, PIN con hash, admin|cajero)

suppliers 1──* supplier_payments *──1 shifts

settings (clave→valor JSON) y activity_log (auditoría)
```

## 1. settings

Configuración llave→valor (el valor es JSON). Se lee con `getSettings()` en `src/main/settings.ts`.

| key | descripción | default |
|---|---|---|
| `brand_name` | nombre del negocio | Fruty Lonch |
| `legal_name` | razón social, **primera línea del ticket** | vacío; configurar en Ajustes |
| `rfc` | RFC, se imprime debajo de la razón social | vacío; configurar en Ajustes |
| `slogan` | lema | Comida fresca y rápida |
| `iva_rate` | tasa de IVA (0.16) | 0.16 |
| `currency` | moneda (ISO) | MXN |
| `printer` | `{enabled, interface, vendor, widthMM}` | deshabilitado |
| `nota_amount` | precio fijo del cobro por nota (comedor) | 80 |
| `usd_exchange_rate` | tipo de cambio MXN por USD para nuevas ventas | 18 |
| `ui_font_scale` / `ui_button_scale` | accesibilidad: letra (1 / 1.15 / 1.3) y botones (1 / 1.25 / 1.5), multiplicadores | 1.1 / 1.15 |

En instalaciones nuevas, `legal_name` y `rfc` empiezan vacíos por privacidad; configúralos en
Ajustes antes de imprimir tickets que deban incluir esos datos.

## 2. categories

| col | tipo | notas |
|---|---|---|
| id | PK | |
| name | TEXT | Guisados, Tacos, Lonches, Bebidas, Tiendita… |
| sort | INT | orden de aparición |
| is_daily_menu | INT | si sus productos se incluyen como menú diario |

## 3. option_groups y option_group_items

Grupos configurables que se anclan a un producto (p. ej. *Tamaño*, *Guarniciones (elige 2)*, *Extras*).

- `min_select` / `max_select`: cuántas opciones debe/puede elegir el cliente.
- `is_required`: obligatorio o prescindible.
- Cada `option_group_items` tiene `price_delta` (incremento de precio al elegir esa opción).
- `option_groups.is_price_by_size`: marca el grupo que puede definir el precio completo por tamaño, sin precio base; requiere selección única y un precio mayor que cero en cada opción.
- `option_groups.source_category_id`: cuando apunta a una categoría del menú diario, las opciones se generan con sus productos activos incluidos en `daily_menu` para esa fecha. Se elige una opción y no se cobra extra; el nombre elegido se guarda como snapshot en el pedido.

## 4. products y product_option_groups

- `products.base_price`: precio sin opciones y sin IVA.
- `products.price_by_size`: cuando vale `1`, no hay precio base y `price_option_group_id` identifica el grupo marcado con `is_price_by_size` que define el precio completo de cada tamaño.
- `product_option_groups` es la tabla puente **n:m** producto↔grupo de opciones.

## 5. daily_menu

Qué se vende cada día y a qué precio.

| col | notas |
|---|---|
| product_id | producto |
| sell_date | 'YYYY-MM-DD' (fecha local) |
| price_override | precio del día; `NULL` ⇒ usa `base_price` |

`UNIQUE(product_id, sell_date)` ⇐ un producto solo se da de alta una vez por fecha.
Índice por `sell_date` (para montar el menú por día).

**Regla de precio vendido**: para productos normales, `price_override ?? base_price` + Σ `price_delta` de opciones. Para `price_by_size = 1`, el precio base y el precio del día son cero; el precio elegido en `price_option_group_id` es el importe completo y las opciones de otros grupos se suman como extras.

## 6. shifts (turnos)

| col | notas |
|---|---|
| opened_at / closed_at | timestamps ISO |
| cashier_name | quien abre el turno |
| opening_cash | efectivo inicial en caja |
| closing_declared | efectivo declarado al cerrar |
| status | `open` / `closed` |

En el corte, `opening_cash` se incluye en el efectivo esperado. Este se calcula con el efectivo
inicial + ventas en efectivo + dólares aplicados convertidos a MXN - pagos a proveedores en
efectivo, y se compara contra `closing_declared`.

## 6b. employee_incidents (incidencias de personal)

Cada registro guarda la fecha, nombre del empleado, turno laboral, falta o incidencia, gastos
médicos en MXN, indicador de vacaciones y comentarios. Se captura desde Turnos mientras hay un
turno de caja abierto y queda asociado a ese turno (`shift_id`) y a un periodo de nómina.

Los periodos son de martes a lunes. La exportación semanal incluye solo el periodo visible y se
puede hacer el lunes o martes; al exportarlo, se archiva (sin borrar sus registros) y se crea el
siguiente periodo. La lista vuelve a quedar vacía para capturar la nueva semana. El archivo
descargado conserva los datos exportados.

`employee_incident_periods`: `start_date`, `end_date` y `archived_at`. `employee_incidents.period_id`
identifica la semana; las fechas se validan para que no se guarden incidencias fuera de ese rango.

## 7. orders / payments

| col | notas |
|---|---|
| order_number | correlativo del día o global, único |
| created_at / paid_at | ISO |
| status | `pendiente` → `completado` (cocina) → `entregado` (caja) / `cancelled` |
| subtotal / iva / total | IVA = `subtotal * iva_rate` capturado a la hora de cobrar |
| shift_id | turno al que pertenece |
| register_id | caja que cobró (terminals). Lo manda el cliente en `x-fruty-terminal` |
| nota_label | comedor o referencia del cobro por nota (máximo 80 caracteres) |
| printed_at / print_count | una sola impresión normal; las reimpresiones se cuentan aparte |

`payments`: un pedido puede tener **varios** pagos (efectivo + tarjeta + transferencia + dólares).
`method` ∈ `cash` | `card` | `transfer` | `nota` | `dollar`. `amount` se guarda en MXN; para
`dollar`, `usd_amount` conserva los USD recibidos. `usd_exchange_rate` (MXN por USD, editable en
Ajustes) se aplica al cobro; cambiarla afecta únicamente las ventas nuevas.

| completed_at / completed_by | lo marca la cocina en `/completar` (pide PIN) |
| delivered_at / delivered_by | lo marca la caja en la pestaña **Pedidos** del POS |

**Cajas y personal** (F8a, para la segunda caja):

- `terminals(id, name, is_active, created_at)`: la lista de puntos de venta. Se crea en Ajustes →
  "Cajas registradas" y cada equipo elige la suya ("Esta caja"). El nombre viaja en la cabecera
  `x-fruty-terminal`; si no existe en la tabla el pedido se guarda **sin** `register_id` (no se
  rechaza la venta). Con ventas registradas la caja no se borra, se desactiva.
- `users(id, name, pin_hash, pin_salt, role, is_active, created_at)`: **tabla sin uso**. Se conservó
  por si algún día se quiere el control de vuelta (el PIN nunca se guarda en claro, `hashPin()` =
  scrypt con sal), pero el POS no pide nombre ni PIN, no hay pantalla de acceso y las rutas de
  usuarios se eliminaron. Los pedidos **no** guardan responsable: quien cobra es la caja
  (`orders.register_id`).
- El único candado que queda es el **PIN de completado**: el setting `orders_complete_pin` lo pide
  `POST /api/auth/login` y el token que devuelve (vive en memoria, expira) es lo único que acepta
  `POST /api/orders/:id/complete`. Sin ese PIN la pantalla de cocina no marca pedidos.
- En la caja, la pestaña Pedidos usa `POST /api/orders/:id/complete-at-register` sin PIN, pero
  exige que la solicitud identifique una caja activa mediante `x-fruty-terminal`. Ambas rutas
  aplican la misma validación y cambio de estado.
- Ese PIN se guarda en `settings` como `orders_complete_pin_hash` = `sal:scrypt(pin)`, nunca en
  claro, y `GET /api/settings` no lo devuelve (solo `orders_complete_pin_set`: hay uno puesto o no).
  Ajustes manda el PIN nuevo por `PUT /api/settings` y el servidor lo hashea.

**El dinero cuenta mientras el pedido no esté cancelado.** Turno, corte y reportes filtran por
`status IN ('pendiente','completado','entregado')` (`PAID_STATUSES` en `api.ts`): que la cocina lo
marque como completado o la caja como entregado nunca lo saca del corte. `cancelled` sí se excluye.

**Los tres estados y quién los mueve** (los pidió el jefe):

```
pendiente  ──(cocina, /completar con PIN)──▶  completado  ──(caja, pestaña Pedidos del POS)──▶  entregado
```

- `pendiente`: el pedido se cobró y está esperando en cocina. Aparece en `/pedidos` y `/completar`.
- `completado`: la cocina ya lo surtió. **Sigue visible en `/pedidos`** (con la etiqueta "Listo") para
  que la caja vea qué falta entregar; sale de `/completar` porque ahí ya no hay trabajo.
- `entregado`: la caja se lo dio al cliente. Es el único estado que desaparece de `/pedidos`.
- Cancelar solo se permite desde `pendiente`.

**Lo permanente no es "pedido"** (lo pidió el jefe): papas, doritos, hielo, bebidas o cualquier cosa
que **no está en el menú del día** (categorías con `is_daily_menu = 0`, como *Tiendita* u *Otros*)
se paga y se entrega ahí mismo. Para que no aparezca en las pantallas de cocina, esos pedidos se
guardan **naciendo `entregado`** (`delivered_at` = hora del cobro, `delivered_by` = `inmediato`).
En cuanto un platillo del menú se combina con algo permanente, el pedido sí es `pendiente` y pasa
por cocina como cualquier otro.

La regla está en un solo lugar: `orderNeedsKitchen()` en `api.ts` (categoría con `is_daily_menu = 1`
y que no sea `Bebidas`). El resumen del pedido trae `kitchen: boolean`, así que las pantallas no
deciden nada por su cuenta.

En `/pedidos` solo se muestra el **folio, la hora, la etiqueta de estado y las notas** del cliente: el
jefe pidió quitar el desglose de platillos para que la pantalla no se saturara. El detalle completo
sigue en el ticket y en la pestaña **Pedidos** del POS.

Los valores viejos se renombran solos al abrir la base (`db/index.ts` → `migrate()`):
`open`/`paid` → `pendiente` y `completed` → `entregado` (lo que la cocina ya había completado se
presumía entregado). Es idempotente: si no quedan filas con el valor viejo, no hace nada.

`nota` (personal del comedor / empleados del aeropuerto) es un caso aparte:

- es el **único** pago del pedido, nunca se mezcla con efectivo/tarjeta/transferencia;
- el monto lo pone el servidor con el ajuste `nota_amount` (lo que llega del cliente se ignora);
- `subtotal`/`iva`/`total` se derivan del precio fijo (`total = nota_amount`, el IVA sedescuenta
  del precio si está activo) y `received` = 0 (nada de efectivo ni cambio);
- **no** entra al efectivo esperado del corte, pero sí aparece en reportes por método;
- el ticket se imprime solo con encabezado + folio + fecha + pie, sin platillos ni importes;
- el cajero captura el comedor o referencia; el corte agrupa por comedor la cantidad de boletos y su total;
- los `order_items` guardan el valor real de lo consumido, así que el reporte por producto
  muestra lo que comieron aunque se haya cobrado el precio de nota.

## 8. order_items / order_item_options

**Snapshot congelado** de lo vendido (historico inmutable):

- `order_items`: `product_id`, `product_name`, `unit_price` (precio final con opciones),
  `qty`, `subtotal`.
- `order_item_options`: cada opción elegida con su `name` y `price_delta` (para el ticket).

Nada se re-consulta del catálogo al imprimir el ticket: el pedido se imprime tal como se cobró.

## 9. suppliers / supplier_payments

Pagos a proveedores (Sabritas, pan, refrescos…): lo que sale de la caja por compras, para que el
corte cuadre con lo que realmente hay en el cajón.

`suppliers`: `name` (único, sin distinguir mayúsculas), `contact`, `notes`, `is_active`,
`created_at`. Un proveedor con pagos **no** se borra: se da de baja (`is_active = 0`) para que el
historial no se rompa.

`supplier_payments`: `supplier_id`, `shift_id` (obligatorio: sin turno abierto no se puede pagar),
`method` ∈ `cash` | `card` | `transfer`, `amount`, `concept` (opcional), `created_at`, `created_by`.

**Solo lo pagado en efectivo sale de la caja:**

```
efectivo esperado del turno = opening_cash + ventas en efectivo − pagos a proveedores en efectivo
```

Tarjeta y transferencia se registran igual (para las cuentas del patrón) pero no mueven el cajón.
El pago se puede deshacer (`DELETE /api/supplier-payments/:id`) mientras el turno siga abierto;
después ya no, y queda en `activity_log`.

## 10. activity_log

Auditoría simple: `type` (sistema/venta/turno/proveedor/impresora…) + `message` + timestamp.

## Convenciones

- Fechas: `YYYY-MM-DD` en columnas de calendario; ISO con hora para eventos (`created_at`).
- Precios: REAL; formatear a 2 decimales en UI (`shared/format.ts`, `fmtMoney`).
- IDs de `node:sqlite` vienen como `number | bigint` → siempre `Number(...)` al usarlos.
- Todas las migraciones futuras: agregar sentencias a `SCHEMA` (es idempotente: `IF NOT EXISTS`).

## Licencia

Una sola fila (`id = 1`). La etapa se calcula contra la fecha de hoy, no se guarda.

| Columna | Qué es |
|---|---|
| `cliente` | Nombre del negocio; lo trae el código activado |
| `codigo` | El código tal como se pegó, para saber con cuál se activó |
| `expira` | Fecha de vigencia (YYYY-MM-DD) |
| `emitido` | Día que se activó |
| `bloqueada` | 1 = el dueño la apagó desde su laptop (`PUT /api/license/lock`) |
| `caja` | La caja principal; en la etapa `una_caja` es la única que cobra |
| `admin_hash` | sha256 de la llave de administración. **Nunca se devuelve por la API** |

En una instalación nueva se crea con `DIAS_PRUEBA` (30) días de vigencia. Detalle en
`docs/LICENCIA.md`.
