# Fruty Lonch POS — Plan del proyecto

> Estado: **F0 completada**. Siguiente fase: F1 (catálogo + menú diario).
> Pendientes operativos: ver `docs/TODO.md`.

## 1. En qué consiste

Punto de venta para **Fruty Lonch** (restaurante + tiendita, México). Cómo trabajan:

- Cobran el platillo según tamaño/opciones: p. ej. un *guisado con dos guarniciones*, tacos,
  lonches, y muchas más preparaciones. Los precios/opciones deben ser **totalmente
  configurables** por producto.
- El **menú cambia cada día**, aunque a veces se repite por 2 días ⇒ menú diario con
  herramientas de copiado rápido (aún por implementar, F1).
- Es también tiendita ⇒ venta directa de productos con precio fijo.
- **Corte de caja por turno** y reportes para el patrón (F5).
- Cobro en **efectivo, tarjeta y/o transferencia** (un pedido puede tener varios métodos).
- Todo es **para llevar** (sin mesas, sin propina).
- **IVA 16%** desglosado en el ticket (configurable).
- **Impresora de tickets** térmica ESC/POS (modelo por confirmar ⇒ arquitectura en capas, F3).
- **Pantallas separadas**: una con el menú público y otra con la lista de pedidos, servidas
  como **páginas web en la red local** (sin cables HDMI) para abrirse en un segundo monitor,
  tablet u otro dispositivo.

## 2. Decisiones de arquitectura (confirmadas con el cliente)

| Decisión | Valor |
|---|---|
| Sistema base | App de escritorio **Windows** (instalable, electron-builder) |
| Pantallas | Web servida por la app en `0.0.0.0:4780` (misma red WiFi) |
| Hardware | 1 PC de caja; pantallas abiertas en navegador |
| Cobro | Efectivo, tarjeta, transferencia (mezclables) |
| Precios | Precio base + grupos de opciones con incremento por opción |
| Menú | Diario (`daily_menu`), con retroceso de días (F1) |
| Ticket | IVA 16% desglosado |
| Modalidad | Solo para llevar |
| Inventario | No (se decidió corte de caja + reportes para el patrón) |
| Impresora | Desconocida ⇒ adaptador modular (F3) |

### Nota técnica sobre la base de datos

Se eligió **`node:sqlite`** (SQLite integrado en Node/Electron) en lugar de `better-sqlite3`
porque este último exige **compilar código nativo** (require gcc/build tools) y el entorno de
desarrollo no lo tiene. Resultado idéntico: un archivo `fruty-pos.db` local, sin dependencias
externas. Documentado también en `AGENTS.md`.

## 3. Componentes de software

1. **Win POS (`/`)** — operación diaria: vender, ver catálogo, programar menú del día, turnos,
   reportes, ajustes (impresora, colores, logo).
2. **Menú público (`/menu`)** — pantalla bonita para mostrar el menú del día. Plantilla
   editable (colores del logo, tipografías, imagen/banner del día). Ver `themes.ts`.
3. **Pantalla de pedidos (`/pedidos`)** — tarjetas grandes en tiempo real vía WebSocket
   (`/ws`), aviso sonoro opcional (F4).
4. **Servidor embebido** — API REST + estáticos + WebSocket en el proceso principal de Electron.
5. **Impresora** — servicio por capas (`printer/index.ts`), configurable en la app (F3).

## 4. Estructura del repositorio

```
fruty-lonch-pos/
├─ electron.vite.config.ts        # build (main, preload, renderer) + proxy de dev
├─ electron-builder.yml           # empaquetado de Windows (fase F6)
├─ tsconfig.{json,node,web}.json  # typecheck estricto separado
├─ src/
│  ├─ main/
│  │  ├─ index.ts                 # Electron: ventana + arranque del servidor
│  │  ├─ server.ts                # Express + ws + rutas + estáticos (también standalone)
│  │  ├─ settings.ts              # ajustes de la app (IVA, colores, impresora...)
│  │  ├─ themes.ts                # plantillas del menú (default)
│  │  ├─ db/index.ts              # wrapper Db + SCHEMA (SQLite vía node:sqlite)
│  │  ├─ db/seed.ts               # datos de demostración
│  │  └─ printer/index.ts         # PrinterService (stub; real en F3)
│  ├─ preload/index.ts            # puente mínimal (versiones)
│  └─ renderer/src/
│     ├─ App.tsx                  # enrutado por ruta: /, /menu, /pedidos
│     ├─ pos/POSApp.tsx           # pantalla principal
│     ├─ menu-display/MenuDisplay.tsx
│     ├─ orders-display/OrdersDisplay.tsx
│     └─ shared/{api,ws,format,types}.ts
├─ templates/menu/default/theme.json   # plantilla predeterminada (referencia; la real se copia al userData)
├─ scripts/server.js                   # arranca el servidor standalone (FRUTY_STANDALONE=1)
├─ docs/                               # plan, datos, TODO, impresora
└─ AGENTS.md                           # contexto para agentes de IA (cuota inicial)
```

## 5. Reglas de negocio clave (guía para desarrollo futuro)

- **Precio de un platillo vendido** = `price_override` del menú diario si existe, si no
  `base_price` del producto, más la suma de `price_delta` de las opciones elegidas
  (tamaño/guarniciones/extras). Ver `buildDailyMenu()` en `server.ts`.
- **Opciones**: cada grupo define `min_select`/`max_select`/`is_required`.
- **Menú día**: `daily_menu(sell_date, product_id, price_override)` con `UNIQUE(product_id, sell_date)`.
- **Venta (F2)**: al cobrar se **congelan** nombre/precio/opciones en `order_items`/`order_item_options`
  para que el histórico no cambie aunque el catálogo evolucione. IVA = `iva_rate * subtotal`,
  total = subtotal + IVA.
- **Corte de caja (F5)**: un turno `shifts` abre con `opening_cash` y cierra con
  `closing_declared`; el corte compara lo esperado por método de pago (`payments`) contra lo
  declarado y se imprime.
- **Pantallas**: `/menu` solo lee; `/pedidos` escucha eventos del hub (tipo `order_created`,
  `order_paid`, etc.) — eventos por definir en F2/F4.

## 6. Supuestos pendientes de confirmar con el cliente

- **Colores/logo real**: se usa una paleta por defecto (verde/rojo frutal) 100% editable en
  la app (F3/F6) hasta que entreguen el logo.
- **Impresora**: el adaptador queda listo; al confirmar modelo se configura en F3
  (ver `docs/PRINTER.md`).
- Con quién/neuvo usuario «cajero» para el corte de turno (nombre, contraseña) — se aterriza en F5.
- IVA: confirmado 16%; precio del menú se interpreta como **precio sin IVA** (el ticket lo
  desglosa). Si prefieren precios ya con IVA, se agrega un switch en ajustes.

## 7. Fases

| Fase | Alcance | Estado |
|---|---|---|
| F0 | Cimientos: Electron+Vite+React+TS, servidor, DB, 3 modos, docs | ✅ |
| F1 | Catálogo, categorías, grupos de opciones, menú diario + editor | ⛳ siguiente |
| F2 | Venta: carrito, opciones, cobro multi-método, ticket con IVA | ⬜ |
| F3 | Impresora: adaptador ESC/POS, configuración, prueba, corte impreso | ⬜ |
| F4 | Pantallas: `/menu` definitivo + personalización, `/pedidos` en vivo | ⬜ |
| F5 | Turnos, corte de caja, reportes (día/producto/método) | ⬜ |
| F6 | Pulido UX, respaldos automáticos, instalador Windows, manual | ⬜ |

Detalle por fase: `docs/TODO.md`.