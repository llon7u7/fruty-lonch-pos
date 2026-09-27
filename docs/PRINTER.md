# Impresora de tickets — estrategia

> **Estado:** el cliente aún no confirma el modelo. El código ya está preparado para
> añadir la capa de impresión sin tocar el resto del sistema.

## Requisito

Imprimir **ticket al cliente** al pagar (con IVA desglosado y métodos de pago) y el
**corte de caja** al cerrar turno. El caso típico en restaurantes mexicanos es una
impresora **térmica de 58 mm o 80 mm con protocolo ESC/POS** por USB (a veces por red/lan).

## Arquitectura (en capas)

`PrinterService` vive en `src/main/printer/index.ts` y recibe su config desde `settings.printer`.

```jsonc
// settings.printer
{
  "enabled": false,      // hasta configurar la impresora
  "interface": "",       // "usb" | "tcp" | "driver"
  "vendor": "",          // fabricante (EPSON, Star, Bixolon, genérico)
  "widthMM": 80          // 58 | 80
}
```

Capas previstas (F3):

1. **ESC/POS vía USB** — la más común. Se enviarán bytes ESC/POS (encabezado, corte de papel, alineación,
   negritas) por el puerto USB asignado a la impresora.
2. **Impresora de red (tcp/ip)** — segundo plano, si tiene tarjeta de red (p. ej. `CUPS`/socket 9100).
3. **Driver del sistema operativo** — último recurso (imprimir a la impresora por defecto de Windows).

El **texto del ticket** se construye desde los datos congelados del pedido
(`order_items` + `order_item_options`) y los `totals` (subtotal / IVA / total / pagos) para
que el ticket coincida exacto con lo cobrado.

## Qué falta para F3

- [ ] Selección del **fabricante/ancho/puerto** en la pantalla de Ajustes.
- [ ] Botón **imprimir prueba** (ya existe la ruta `POST /api/printer/test`, hoy devuelve stub).
- [ ] Envío real de bytes ESC/POS en el adaptador.
- [ ] Ticket de venta y ticket de corte de caja.

## Cuando el cliente diga el modelo

1. Anotar: **marca y modelo**, **conexión** (USB/red), **ancho** (58/80 mm), si es ESC/POS estándar o
   propietario, y la letra usada (p. ej. Epson de 12x24).
2. Actualizar la config en Ajustes (no hace falta tocar código para lo estándar).
3. Si el modelo usa comandos propietarios, solo cambia la capa 1 de `printer/index.ts`
   (el resto del sistema no se toca).
4. Correr una **prueba real** y validar el corte de papel y la alineación del IVA.

## Riesgos / pendientes

- En Windows, una térmica USB suele llegar como **puerto virtual** o con driver; se preferirá
  el protocolo USB del fabricante o el driver del sistema.
- Si no hay impresora disponible al desarrollar, el ticket se puede **previsualizar** en una
  vista de la app (utilidad extra para el cliente).