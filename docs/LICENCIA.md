# Licencia (suscripción mensual)

El POS se cobra por mes. Para que el pago se pueda exigir, el sistema trae una licencia con vigencia
que el dueño (tú) renueva con un código. La idea es que **nunca se quede al restaurante sin poder
trabajar de golpe**: primero se avisa, después se recorta, y lo último es el bloqueo.

## Las cuatro etapas

La etapa se calcula en el servidor (caja 1) a partir de la fecha de vigencia que trae el código
activado. No hay que cambiar nada a mano: cuando se vence, sola se va bajando de etapa.

| Etapa | Cuándo | Qué pasa |
|---|---|---|
| `activa` | hasta la fecha del código | Todo normal, sin aviso. |
| `cortesia` | los 7 días siguientes a que vence (`DIAS_CORTESIA`) | Aviso siempre visible arriba, pero **se sigue vendiendo**. |
| `una_caja` | pasada la cortesía | Solo la caja principal cobra. La otra caja recibe 402 y su propio aviso. |
| `bloqueada` | cuando lo apagas tú desde tu laptop | Ninguna caja cobra. |

Una instalación nueva arranca con **30 días de prueba** (`DIAS_PRUEBA`) para que se pueda usar de
inmediato sin pedir nada.

## Qué NO se corta nunca

Solo se corta la **venta** (`POST /api/orders`) y el **pago a proveedores** (que también es salida de
dinero). Todo lo demás sigue funcionando aunque esté `bloqueada`:

- ver los pedidos e imprimirlos
- completarlos en cocina y entregarlos
- **abrir y cerrar turno, y hacer el corte de caja**
- reportes, proveedores (consultar), ajustes

Si el corte no se pudiera hacer, el turno se quedaría abierto y el dinero no quadraría, que es justo
lo que el dueño del restaurante no puede dejar pasar. Cuando se implemente algo nuevo que **mueva
dinero**, hay que decidir si entra por `vendeEstaCaja()` en `api.ts` o si se deja pasar.

## Las dos cajas

La licencia vive en la base de **caja 1** (la que guarda los datos), así que caja 2 hereda el estado
sin hacer nada: cuando se corta, se cortan las dos. En la etapa `una_caja` la que sigue cobrando es
la caja principal, que se anota sola la primera vez que habla con el servidor (`fijarCajaPrincipal`)
y viene de `dirs.caja`, que `index.ts` lee de `caja.json`.

## Generar un código (esto lo corres tú)

```bash
node scripts/generar-licencia.cjs --cliente "Fruty Lonch" --meses 1
node scripts/generar-licencia.cjs --cliente "Fruty Lonch" --dias 45
node scripts/generar-licencia.cjs --cliente "Fruty Lonch" --expira 2026-12-31
node scripts/generar-licencia.cjs --cliente "Fruty Lonch" --meses 1 --guardar ~/fruty-licencias/codigos/2026-10.txt
```

Imprime el código en una sola línea. Se lo mandas al cliente (WhatsApp es perfecto) y él lo pega en
**Ajustes → Licencia → Activar**. Si el pegado se come espacios o guiones, el POS los ignora.

**La primera vez** usa `--llave-admin`: eso genera una llave de administración y la mete dentro del
código, así que queda instalada en la caja. Es la que te permite bloquear y desbloquear en remoto.
Los códigos siguientes la conservan si no la traen.

Revisar un código sin abrir nada:

```bash
node scripts/probar-licencia.cjs "FRUTY-...."
node scripts/probar-licencia.cjs --licencia   # la que está en la base de datos
```

## Bloquear y desbloquear desde tu laptop

Hace falta que tu laptop llegue a la caja 1. Como la caja 1 **no se expone a internet** (el 4780 sin
autenticación no puede abrirse al mundo), el camino es uno de estos:

- **Tailscale** (gratis, lo más cómodo): se instala en la caja 1 y en tu laptop, y tu laptop ya ve
  `http://100.x.x.x:4780` de la caja 1 desde donde estés, sin abrir puertos.
- estar en la misma red del restaurante (cuando vas a visitarlos).
- VPN del router, si ya tienen una.

Con la red lista:

```bash
# bloquear
curl -X PUT http://IP-DE-LA-CAJA-1:4780/api/license/lock \
  -H 'x-fruty-admin: TU-LLAVE' -H 'content-type: application/json' \
  -d '{"bloqueada":true}'

# desbloquear
curl -X PUT http://IP-DE-LA-CAJA-1:4780/api/license/lock \
  -H 'x-fruty-admin: TU-LLAVE' -H 'content-type: application/json' \
  -d '{"bloqueada":false}'
```

Sin la llave correcta responde 403. Poner un código nuevo también quita el bloqueo.

## La llave criptográfica

- La **privada** está en `~/fruty-licencias/llave-privada.pem` (fuera del repo, permisos 600).
  **Copia de seguridad: si la pierdes, no puedes volver a generar códigos** (tendrías que generar un
  par nuevo, cambiar `LICENSE_PUBLIC_KEY_B64` y volver a instalar la app).
- La **pública** está en `src/main/license-public-key.ts` y va dentro de la app.

El código es un `base64url(json).firma` firmado con **Ed25519**. La app solo valida; no puede
fabricar uno. Por eso el restaurante no puede alargar la licencia ni aunque desarme el código: sin
la privada no hay forma de firmar, y la fecha de la base se puede cambiar a mano, pero el código
guardado deja de cuadrar y la app lo rechaza.

Ojo: la fecha `expira` se guarda en la base, así que alguien con acceso al disco **podría** moverla.
La firma protege el código, no el contenido de la base. Contra el dueño del restaurante (que no
va a estar manipulando la base a mano) sobra; contra alguien técnico con la máquina en la mano, no
es una barrera. Si algún día hace falta más, el siguiente paso es anclar la fecha a un contador
monótono o a una copia firmada fuera de la máquina.

## Dónde está cada cosa

| Cosa | Archivo |
|---|---|
| Etapas, mensajes y verificación del código | `src/main/license.ts` |
| Llave pública | `src/main/license-public-key.ts` |
| Tabla `license` (una fila, `id = 1`) | `src/main/db/index.ts` (SCHEMA) |
| Rutas `/api/license*` y el corte de la venta | `src/main/api.ts` (`vendeEstaCaja`) |
| Aviso en pantalla | `src/renderer/src/pos/components/LicenciaAviso.tsx` |
| Consulta del estado | `src/renderer/src/shared/licencia.ts` |
| Tarjeta de Ajustes | `src/renderer/src/pos/settings/SettingsScreen.tsx` |
| Generador y verificador | `scripts/generar-licencia.cjs`, `scripts/probar-licencia.cjs` |
| Prueba de punta a punta | `scripts/prueba-licencia.sh` (levanta su propia base en `/tmp/lic`) |

## Probarlo

```bash
npm run build
bash scripts/prueba-licencia.sh
```

Levanta un servidor aparte en el 4981 con su propia base (no toca la real) y recorre las cuatro
etapas: activa, cortesía, una caja, bloqueada, y que un código nuevo lo reviva.
