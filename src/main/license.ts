import { createHash, createPublicKey, timingSafeEqual, verify } from 'node:crypto'
import type { Db } from './db'
import { LICENSE_PUBLIC_KEY_B64 } from './license-public-key'

/**
 * Suscripción mensual: el POS se usa normal mientras la licencia está vigente y, si se vence, se
 * va avisando primero y se va restricting después. La idea es que nunca se quede al restaurante
 * sin poder trabajar de golpe: lo que se corta es la VENTA, no el ver los pedidos, ni imprimir,
 * ni el corte de caja (si no, el dinero no cuadra y el que se molesta es el cliente).
 *
 * El estado sale de una fila de la tabla `license` y se calcula contra la fecha de hoy, así que
 * no hay que andar "cambiando el estado": solo se guarda la fecha de vigencia y el código que la
 * activó. Las etapas son:
 *
 *   activa      -> hasta la fecha de vigencia. Todo normal, sin avisos.
 *   cortesia    -> 7 días después de vencerse. Aviso siempre visible, pero se sigue vendiendo.
 *   una_caja   -> pasado el plazo. Solo la caja principal (la que guarda los datos) puede vender.
 *   bloqueada   -> lo apaga el dueño del sistema desde su laptop. Ninguna caja vende.
 *
 * El bloqueo lo pone `PUT /api/license/lock` con la llave de administración, que se instala sola
 * con el primer código que se activa. OJO: para que eso sirva "desde la laptop" hace falta que la
 * laptop del dueño llegue a la caja 1 por la red (misma red, o Tailscale; ver docs/LICENCIA.md).
 */
export type LicenseStage = 'activa' | 'cortesia' | 'una_caja' | 'bloqueada'

export interface LicenseRow {
  cliente: string
  codigo: string
  expira: string
  emitido: string
  bloqueada: number
  caja: string
  admin_hash: string
}

/** Días de cortesía tras vencerse antes de que se empiece a restricting. */
export const DIAS_CORTESIA = 7

/** Una instalación nueva arranca con este mes incluido, para probar sin pedir nada. */
export const DIAS_PRUEBA = 30

export interface LicenseState {
  stage: LicenseStage
  cliente: string
  /** Fecha de vigencia (YYYY-MM-DD), tal como la devuelve la licencia. */
  expira: string
  emitido: string
  /** Días que faltan para que termine (ya sea la vigencia o la cortesía); 0 si ya pasó. */
  diasRestantes: number
  /** Ventana de cortesía: sigue en `cortesia` hasta esta fecha. */
  hastaCortesia: string
  /** En `una_caja` y `bloqueada` no se puede cobrar; en `cortesia` sí. */
  permiteVender: boolean
  /** Caja que puede seguir vendiendo en la etapa `una_caja` (la que guarda los datos). */
  cajaPermitida: string
  bloqueada: boolean
  /** Aviso para el que está cobrando, sintones de regaño. */
  mensaje: string
  /** Aviso para una caja que no es la principal y ya no puede cobrar. */
  mensajeCajaSecundaria: string
  /** Si esta caja en particular puede vender ahora. */
  estaCajaVende: boolean
}

interface CodePayload {
  /** Cliente. */
  c: string
  /** Vence (YYYY-MM-DD), ya en horario local de México. */
  e: string
  /** Hash de la llave de administración, para poder bloquear en remoto. */
  a?: string
}

/** Suma de días a una fecha YYYY-MM-DD sin desfasarse por zona horaria. */
export function sumarDias(fecha: string, dias: number): string {
  const [a, m, d] = fecha.split('-').map(Number)
  const dt = new Date(Date.UTC(a ?? 1970, (m ?? 1) - 1, d ?? 1))
  dt.setUTCDate(dt.getUTCDate() + dias)
  return dt.toISOString().slice(0, 10)
}

/** Días entre hoy y una fecha YYYY-MM-DD, en rojo si ya pasó. */
function diasHasta(hoy: string, fecha: string): number {
  const f = (s: string): number => Date.parse(`${s}T00:00:00Z`) / 86_400_000
  return Math.round(f(fecha) - f(hoy))
}

/** Fecha de hoy en la zona del proceso (la gente piensa en su reloj, no en UTC). */
export function hoyLocalISO(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function leerFila(db: Db): LicenseRow {
  const r =
    db.get<LicenseRow>(
      `SELECT cliente, codigo, expira, emitido, bloqueada, caja, admin_hash
         FROM license WHERE id = 1`
    ) ??
    ({
      cliente: '',
      codigo: '',
      expira: sumarDias(hoyLocalISO(), DIAS_PRUEBA),
      emitido: '',
      bloqueada: 0,
      caja: '',
      admin_hash: ''
    } satisfies LicenseRow)
  return {
    cliente: r.cliente ?? '',
    codigo: r.codigo ?? '',
    expira: r.expira ?? '',
    emitido: r.emitido ?? '',
    bloqueada: Number(r.bloqueada ?? 0),
    caja: r.caja ?? '',
    admin_hash: r.admin_hash ?? ''
  }
}

/** El estado completo, ya con la etapa resuelta y los textos del aviso. */
export function estadoLicencia(db: Db, cajaActual = ''): LicenseState {
  const row = leerFila(db)
  const hoy = hoyLocalISO()
  const hastaCortesia = row.expira ? sumarDias(row.expira, DIAS_CORTESIA) : hoy
  const diasRestantes = Math.max(0, diasHasta(hoy, hastaCortesia))
  const cajaPermitida = row.caja
  const caducada = row.expira !== '' && hoy > row.expira
  const enCortesia = caducada && hoy <= hastaCortesia

  let stage: LicenseStage
  if (Number(row.bloqueada) === 1) stage = 'bloqueada'
  else if (!caducada) stage = 'activa'
  else if (enCortesia) stage = 'cortesia'
  else stage = 'una_caja'

  const permiteVender = stage === 'activa' || stage === 'cortesia'
  const esPrincipal = cajaPermitida === '' || cajaActual === '' || cajaActual === cajaPermitida
  const estaCajaVende = stage === 'bloqueada' ? false : permiteVender || (stage === 'una_caja' && esPrincipal)

  // todavía sin código activado no hay nombre de negocio, así que los textos no nombran a nadie
  const de = (que: string): string => (row.cliente === '' ? que : ` de ${row.cliente}`)
  let mensaje = ''
  if (stage === 'bloqueada') {
    mensaje = `El servicio${de('')} está suspendido por falta de pago. Para volver a usarlo, activa el acceso con tu código.`
  } else if (stage === 'una_caja') {
    mensaje = `Venció la licencia${de('')}. Se puede seguir usando en una sola caja mientras completas el pago. Activa tu código para volver a usar todas.`
  } else if (stage === 'cortesia') {
    const texto = diasRestantes === 1 ? '1 día' : `${diasRestantes} días`
    mensaje = `Venció tu licencia${de('')}. Tienes ${texto} de cortesía para completar el pago sin que se corte nada; después se seguirá en una sola caja.`
  }
  const mensajeCajaSecundaria =
    stage === 'una_caja' && !esPrincipal
      ? 'Esta caja está pausada por falta de pago. La caja principal sigue funcionando; activa tu código para volver a usar esta.'
      : ''

  return {
    stage,
    cliente: row.cliente,
    expira: row.expira,
    emitido: row.emitido,
    diasRestantes,
    hastaCortesia,
    permiteVender,
    cajaPermitida,
    bloqueada: Number(row.bloqueada) === 1,
    mensaje,
    mensajeCajaSecundaria,
    estaCajaVende
  }
}

const PREFIJO = 'FRUTY'

/** Sella un código para que la app lo pueda leer, sin poder fabricar uno. */
export function armarCodigo(payload: CodePayload, firmaB64: string): string {
  const cuerpo = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url')
  return `${PREFIJO}-${cuerpo}.${firmaB64}`
}

/**
 * Revisa un código pegado por el cliente. Se quitan espacios y guiones de tanto en tanto antes de
 * probar, porque el código se copia a mano y es larguísimo.
 */
export function leerCodigo(pegado: string): { payload: CodePayload; codigo: string } | null {
  // solo se quitan los espacios: el resto NO se pasa a mayúsculas porque es base64, y ahí las
  // mayúsculas y minúsculas son letras distintas (pasarlo a mayúsculas lo deja sin validez).
  const limpio = pegado.replace(/\s+/g, '')
  if (limpio.slice(0, PREFIJO.length + 1).toUpperCase() !== `${PREFIJO}-`) return null
  const partes = limpio.slice(PREFIJO.length + 1).split('.')
  if (partes.length !== 2 || partes[0] === '' || partes[1] === '') return null
  const [cuerpo, firma] = partes
  const bytes = Buffer.from(cuerpo, 'base64url')
  const ok = verify(null, bytes, createPublicKey({ key: Buffer.from(LICENSE_PUBLIC_KEY_B64, 'base64'), format: 'der', type: 'spki' }), Buffer.from(firma, 'base64'))
  if (!ok) return null
  try {
    const payload = JSON.parse(bytes.toString('utf8')) as CodePayload
    if (typeof payload.c !== 'string' || typeof payload.e !== 'string') return null
    if (!/^\d{4}-\d{2}-\d{2}$/.test(payload.e)) return null
    return { payload, codigo: limpio }
  } catch {
    return null
  }
}

/** Guarda la licencia que traía el código. Si el código no trae llave, se conserva la que había. */
export function activarLicencia(db: Db, pegado: string): { ok: true; estado: LicenseState } | { ok: false; error: string } {
  const leido = leerCodigo(pegado)
  if (!leido) {
    return { ok: false, error: 'El código no es válido. Revisa que no le falte nada y que lo pegues completo.' }
  }
  const { payload, codigo } = leido
  const actual = leerFila(db)
  db.run(
    `UPDATE license
        SET cliente = ?, codigo = ?, expira = ?, emitido = ?, bloqueada = 0, admin_hash = ?
      WHERE id = 1`,
    payload.c,
    codigo,
    payload.e,
    hoyLocalISO(),
    payload.a ?? actual.admin_hash
  )
  return { ok: true, estado: estadoLicencia(db) }
}

/** Compara la llave de administración en contra de la que se instaló con el código. */
export function esLlaveAdmin(db: Db, llave: string): boolean {
  const guardado = leerFila(db).admin_hash
  if (guardado === '' || llave === '') return false
  const a = Buffer.from(crearHashAdmin(llave), 'hex')
  const b = Buffer.from(guardado, 'hex')
  return a.length === b.length && timingSafeEqual(a, b)
}

export function crearHashAdmin(llave: string): string {
  return createHash('sha256').update(llave, 'utf8').digest('hex')
}

/** Enciende o apaga el bloqueo total. Nada más lo puede hacer el dueño del sistema. */
export function ponerBloqueo(db: Db, bloqueada: boolean): void {
  db.run('UPDATE license SET bloqueada = ? WHERE id = 1', bloqueada ? 1 : 0)
}

/**
 * La caja principal es la que guarda los datos (caja 1). Se anota sola la primera vez, para que
 * en la etapa `una_caja` quede claro cuál sigue vendiendo. Si no se sabe, la que llega de
 * `x-fruty-terminal` vacía (o sea, un navegador suelto) cuenta como principal.
 */
export function fijarCajaPrincipal(db: Db, caja: string): void {
  if (caja === '') return
  if (leerFila(db).caja === '') {
    db.run('UPDATE license SET caja = ? WHERE id = 1', caja)
  }
}
