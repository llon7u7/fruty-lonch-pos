# Fruty Lonch POS

Punto de venta para **Fruty Lonch**: restaurante + tiendita. App de escritorio con
pantallas web de **menú** y de **pedidos** en la red local, impresora de tickets y
corte de caja por turno.

> Para desarrolladores/agentes de IA: empieza por **`AGENTS.md`**.
> Plan y pendientes: `docs/PROJECT.md`, `docs/TODO.md`, `docs/DATA_MODEL.md`, `docs/PRINTER.md`.

## Manual breve para el restaurante

- La **app** (escritorio) es la caja: vender, programar el menú del día, turnos y reportes.
- El **menú** y los **pedidos** se abren en cualquier dispositivo de la misma WiFi
  (`http://IP-de-la-PC:4780/menu` y `…/pedidos`) — sin cables.
- Los precios permiten **tamaños/guarniciones/extras** configurables por platillo.
- El ticket desglosa **IVA 16%** y se imprime con la impresora térmica.

### Inicio de cada día

1. Abre la aplicación y entra a **Turnos**.
2. Escribe el nombre del cajero y el efectivo inicial; presiona **Abrir turno**.
3. En **Menú del día**, agrega los platillos que se venderán y revisa sus precios.
4. En **Venta**, agrega productos, selecciona opciones y cobra.

### Menú y pantallas

- **Pantalla de menú** abre `/menu`; **Pantalla de pedidos** abre `/pedidos`.
- Desde **IP local** copia la dirección que debe abrirse en la TV o monitor del negocio.
- En **Ajustes > Abrir personalizador** puedes cambiar colores, marca y diseño del menú.
- Los cambios del menú público se actualizan automáticamente.

### Cierre y reportes

1. En **Turnos**, revisa el efectivo esperado y presiona **Imprimir corte** si necesitas el ticket.
2. Cuenta el efectivo, escríbelo en **Cerrar turno** y confirma.
3. En **Reportes**, selecciona un rango para consultar ventas por producto, método y turno.

La base de datos se respalda automáticamente al iniciar la app en `backups` dentro de la carpeta de datos de Fruty Lonch. Se conservan los últimos 30 respaldos.

## Para desarrolladores: arranque rápido

```bash
npm install
npm run dev        # abre la app (requiere pantalla)
npm run typecheck  # verificación de tipos
npm run build      # genera out/
```

Servidor embebido: puerto `4780` (variables: `FRUTY_PORT`, `FRUTY_DATA_DIR`,
`FRUTY_STATIC_DIR`, `FRUTY_TEMPLATES_DIR`).

## Estado

Fases **F0 a F5 completadas**. F6 está en preparación de entrega; falta probar la impresora real y generar el instalador Windows en un entorno Windows.