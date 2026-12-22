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

## Bloquear y desbloquear desde tu laptop (con Tailscale)

La caja 1 **no se puede exponer a internet** (el 4780 no tiene autenticación), pero con Tailscale no
hace falta abrir ningún puerto: las dos máquinas se ven por una red privada de 100.x.x.x aunque estén
en ciudades distintas. Es gratis hasta 100 equipos, y se entra con la cuenta de Google que ya usas.

### Una sola vez, en cada máquina

**En la caja 1 (Windows del restaurante):** se instala desde https://tailscale.com/download, se
inicia sesión con tu cuenta y se deja prendido. En Windows corre como servicio, así que prende solo
con la computadora. Importante: esa PC tiene que estar en la red del restaurante, y si se reinstala
o se le cambia el disco hay que volver a instalar Tailscale y a iniciar sesión.

**En tu laptop:** lo mismo, https://tailscale.com/download.

Prueba que ya se ven:

```bash
tailscale status        # tiene que listar la caja
```

### luego, cada mes o cada vez que haga falta

```bash
node scripts/licencia-remota.cjs                  # en qué etapa está
node scripts/licencia-remota.cjs --activar "FRUTY-..."  # le renuevas la licencia sin que toque nadie
node scripts/licencia-remota.cjs --bloquear       # la apagas
node scripts/licencia-remota.cjs --desbloquear    # la vuelves a prender
```

O lo mismo con `licencia` (ejecutable en `~/bin/licencia`, ya en el PATH), que funciona desde
cualquier carpeta y con cualquier consola: `licencia`, `licencia --activar "FRUTY-..."`,
`licencia --bloquear`, `licencia --desbloquear`. No era un alias de bash (ese solo vivía en las
consolas interactivas) sino un programa de verdad, para que no dé "command not found".

`--activar` es lo que hace que el mes no dependa de que el cliente conteste: se pega el código y ya.
Avisa si el código **no** trae llave de administración (esa caja se quedaría sin poder bloquearse
desde afuera) o si trae una distinta a la de `llave-admin.txt`.

#### Renovar sin ir al restaurante

Genera el código en la laptop que guarda la llave privada y actívalo directamente en Caja 1 por
Tailscale. Por ejemplo, para renovar un mes:

```bash
node scripts/generar-licencia.cjs --cliente "Fruty Lonch" --meses 1
licencia --activar "FRUTY-CÓDIGO-COMPLETO" --servidor http://100.x.x.x:4780
licencia --estado --servidor http://100.x.x.x:4780
```

En el segundo comando reemplaza `100.x.x.x` por la IP de Tailscale de Caja 1 y pega el código
completo generado en el primero, respetando mayúsculas y minúsculas. Se pueden emitir varios meses
con `--meses 3`, por ejemplo. No agregues `--llave-admin` en una renovación normal: la llave que
ya está instalada se conserva. `--desbloquear` solo quita una suspensión; no renueva la fecha de
vigencia. La renovación requiere activar un código firmado nuevo.

El script hace todo solo:

1. busca la caja en `tailscale status` (la que tenga "caja" en el nombre) y guarda su IP en
   `~/fruty-licencias/caja1.txt` para no buscarla cada vez;
2. toma la llave de administración de `~/fruty-licencias/llave-admin.txt` (se guardó sola al generar
   el primer código con `--llave-admin`);
3. manda el bloqueo y te dice en qué etapa quedó.

Si la caja no se llama "caja..." o hay varias:

```bash
node scripts/licencia-remota.cjs --caja NOMBRE-EXACTO
```

Y si un día no hay Tailscale (o estás en el restaurante), se le dice a mano a dónde conectarse:

```bash
node scripts/licencia-remota.cjs --servidor http://192.168.1.78:4780
```

Sin la llave correcta el servidor responde 403. Poner un código nuevo también quita el bloqueo.

**Ojo:** bloquear requiere que las dos máquinas estén conectadas a internet (por eso Tailscale y no
un script suelto). Si el restaurante se quedó sin internet, el bloqueo no se puede mandar desde
afuera: se tendría que hacer en la máquina o en el próximo corte.

## OJO: el reloj de la caja 1 manda

La vigencia se compara contra la fecha de **la computadora de caja 1**, no contra internet. Si esa
PC tiene mal la hora (o la pierde en un apagón largo sin pila), la licencia se va a leer mal: puede
marcar al día a una licencia vencida o al revés. No es una falla de la licencia sino del reloj, y
afecta igual a los pedidos, al turno y al corte, así que conviene:

- que la caja 1 tenga la hora automática activada (Windows: "Hora de Windows → Sincronizar
  automáticamente", que es el NTP del sistema);
- si se nota rareza, revisarla antes de cobrar.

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
| Bloqueo desde la laptop | `scripts/licencia-remota.cjs` |
| Prueba de punta a punta | `scripts/prueba-licencia.sh` (levanta su propia base en `/tmp/lic`) |

## Probarlo

```bash
npm run build
bash scripts/prueba-licencia.sh
```

Levanta un servidor aparte en el 4981 con su propia base (no toca la real) y recorre las cuatro
etapas: activa, cortesía, una caja, bloqueada, y que un código nuevo lo reviva.
