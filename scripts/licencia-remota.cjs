#!/usr/bin/env node
/**
 * Bloquea, desbloquea o consulta la licencia de la caja 1 desde tu laptop, sin tener que estar en el
 * restaurante. Busca sola la caja por Tailscale, usa sola la llave de administración que se guardó al
 * generar el primer código, y al final te dice en qué etapa quedó.
 *
 *   node scripts/licencia-remota.cjs               # en qué etapa está
 *   node scripts/licencia-remota.cjs --bloquear
 *   node scripts/licencia-remota.cjs --desbloquear
 *   node scripts/licencia-remota.cjs --activar "FRUTY-..."   # renovar la licencia a distancia
 *   node scripts/licencia-remota.cjs --bloquear --caja caja1-pos
 *   node scripts/licencia-remota.cjs --estado --servidor http://192.168.1.78:4780
 *
 * Para que funcione hace falta Tailscale instalado y prendido en las dos máquinas (la caja 1 y tu
 * laptop). Está documentado en docs/LICENCIA.md. Si no lo usas, `--servidor` apunta a cualquier
 * otra dirección donde llegue el 4780 (la red del restaurante, por ejemplo).
 */
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const args = process.argv.slice(2)
const opcion = (nombre, porDefecto = '') => {
  const i = args.indexOf(`--${nombre}`)
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : porDefecto
}
const tiene = (nombre) => args.includes(`--${nombre}`)

const CARPETA = path.join(os.homedir(), 'fruty-licencias')
const archivoLlave = opcion('llave') || path.join(CARPETA, 'llave-admin.txt')
const archivoCaja = path.join(CARPETA, 'caja1.txt')

/** La IP de Tailscale de la caja 1. Si ya se encontró una vez, se guarda para no buscarla cada vez. */
function ipDeLaCaja() {
  const guardada = fs.existsSync(archivoCaja)
    ? fs.readFileSync(archivoCaja, 'utf8').split('\n')[0].trim()
    : ''
  const guardadaTailscale = guardada.startsWith('100.') ? guardada : ''
  if (guardadaTailscale !== '') return guardadaTailscale

  const pedido = opcion('caja')
  try {
    execFileSync('tailscale', ['--version'], { stdio: 'ignore' })
  } catch {
    console.error('No está Tailscale en esta máquina. Instálalo o usa --servidor http://IP:4780')
    process.exit(1)
  }
  const estado = JSON.parse(execFileSync('tailscale', ['status', '--json'], { encoding: 'utf8' }))
  const pares = Object.values(estado.Peer ?? {})
  const el = pares.find((p) => {
    const nombre = `${p.HostName ?? ''} ${p.DNSName ?? ''}`
    return pedido === '' ? /caja/i.test(nombre) : nombre.toLowerCase().includes(pedido.toLowerCase())
  })
  if (!el) {
    console.error(`No encontré una caja${pedido === '' ? '' : ` que se llame "${pedido}"`} en Tailscale.`)
    console.error('Equipos que veo:', pares.map((p) => p.HostName).join(', ') || '(ninguno)')
    console.error('Si el equipo tiene otro nombre: --caja NOMBRE   o   --servidor http://IP:4780')
    process.exit(1)
  }
  const ip = (el.TailscaleIPs ?? []).find((x) => x.startsWith('100.')) ?? (el.TailscaleIPs ?? [])[0]
  fs.mkdirSync(CARPETA, { recursive: true })
  fs.writeFileSync(archivoCaja, `${ip}\n${el.HostName ?? ''}\n`)
  return ip
}

const servidor = opcion('servidor') || `http://${ipDeLaCaja()}:4780`

const hayLlave = fs.existsSync(archivoLlave)
const llave = hayLlave ? fs.readFileSync(archivoLlave, 'utf8').trim() : ''

const crypto = require('node:crypto')

const ETAPAS = {
  activa: 'al día, sin avisos',
  cortesia: 'vencida, en cortesía (todavía se vende en las dos cajas)',
  una_caja: 'vencida, solo cobra la caja principal',
  bloqueada: 'suspendida, no cobra ninguna caja'
}

/**
 * Lo que trae el código, para poder avisar si esa caja se quedó sin la llave de administración
 * (que es lo que impide bloquearla después desde aquí).
 */
function contenidoDelCodigo(codigo) {
  try {
    const partes = String(codigo).trim().split('.')
    if (partes.length < 2) return null
    return JSON.parse(Buffer.from(partes[0].slice(6), 'base64url').toString('utf8'))
  } catch {
    return null
  }
}

function hashDeLaLlave() {
  return crypto.createHash('sha256').update(llave, 'utf8').digest('hex')
}

function leerDelTeclado() {
  try {
    return fs.readFileSync(0, 'utf8').trim()
  } catch {
    return ''
  }
}

async function pedir(ruta, opciones = {}) {
  let r
  try {
    r = await fetch(`${servidor}/api/license${ruta}`, { ...opciones, signal: AbortSignal.timeout(15000) })
  } catch (e) {
    console.error(`No hay respuesta de ${servidor}.`)
    console.error(
      e?.cause?.code === 'ECONNREFUSED'
        ? 'En esa máquina no hay nada escuchando en el 4780: el sistema no está abierto, o no es la caja 1.'
        : 'No se pudo ni conectar: revisa que esa máquina esté en Tailscale (tailscale status), prendida y con el sistema abierto.'
    )
    process.exit(1)
  }
  const cuerpo = await r.json().catch(() => ({}))
  if (!r.ok || cuerpo.ok !== true) {
    if (r.status === 403) {
      console.error('La caja 1 no tiene llave de administración instalada.')
      console.error('Se instala sola al activar el primer código generado con --llave-admin.')
    }
    console.error(`El servidor respondió ${r.status}: ${cuerpo.error ?? 'sin explicación'}`)
    process.exit(1)
  }
  return cuerpo.data
}

app_licencia()

async function app_licencia() {
  const bloquear = tiene('bloquear')
  const desbloquear = tiene('desbloquear')
  const activar = tiene('activar')
  console.log(`Caja 1 en ${servidor}`)

  if (activar) {
    const codigo = (opcion('activar') || '').trim() || leerDelTeclado()
    if (codigo === '') {
      console.error('No se pasó ningún código. Se usa así:  licencia --activar "FRUTY-..."')
      process.exit(1)
    }
    const traigoLaLlave = contenidoDelCodigo(codigo)
    if (traigoLaLlave === null) {
      if (/\.\.\.|…/.test(codigo)) {
        console.error('Ese código está cortado: se le ven los puntos suspensivos.')
        console.error('El código completo son unos 140 caracteres en una sola línea.')
        console.error('Cópialo entero desde donde lo imprimiste; no lo escribas a mano.')
      } else {
        console.error('Ese código no se ve bien. Se copia en una sola línea, sin espacios ni comillas.')
      }
      process.exit(1)
    }
    const estado = await pedir('/activate', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ codigo })
    })
    console.log(`\nACTIVADA. ${estado.cliente ?? 'Sin nombre'} hasta el ${estado.expira}`)
    if (estado.permiteVender) console.log(`Sigue vendiendo: ${ETAPAS[estado.stage]}`)
    if (traigoLaLlave.a === undefined) {
      console.log('\nOJO: este código NO trae llave de administración.')
      console.log('Esa caja no se podrá bloquear desde aquí con "licencia --bloquear".')
      console.log('Genera otro código con --llave-admin y vuelve a activarlo en esa caja.')
    } else if (llave !== '' && traigoLaLlave.a !== hashDeLaLlave()) {
      console.log('\nOJO: este código trae una llave de administración que no es la de tu laptop.')
      console.log('Revisa que ~/fruty-licencias/llave-admin.txt sea el bueno, o genera el código --llave-admin.')
    } else {
      console.log('Trae tu llave de administración: se puede bloquear desde aquí.')
    }
  } else if (bloquear || desbloquear) {
    if (llave === '') {
      console.error(`No está la llave de administración en ${archivoLlave}`)
      console.error('Se guarda sola al generar el primer código con --llave-admin.')
      process.exit(1)
    }
    const estado = await pedir('/lock', {
      method: 'PUT',
      headers: { 'x-fruty-admin': llave, 'content-type': 'application/json' },
      body: JSON.stringify({ bloqueada: bloquear })
    })
    console.log(`\n${bloquear ? 'BLOQUEADA' : 'DESBLOQUEADA'}. Ahora está: ${ETAPAS[estado.stage]}`)
    if (estado.mensaje) console.log(`Lo ve así: ${estado.mensaje}`)
  } else {
    const estado = await pedir('')
    console.log(`\nEstado: ${ETAPAS[estado.stage]}`)
    if (estado.cliente) console.log(`Negocio: ${estado.cliente}`)
    if (estado.expira) console.log(`Vence: ${estado.expira}`)
    if (estado.diasRestantes > 0 && estado.stage !== 'activa') {
      console.log(`Días de cortesía que le quedan: ${estado.diasRestantes}`)
    }
    if (estado.mensaje) console.log(`Aviso en pantalla: ${estado.mensaje}`)
  }
}
