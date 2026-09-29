#!/usr/bin/env node
/**
 * Genera los códigos de acceso del POS. Esto lo corre el dueño del sistema (tú), en tu laptop,
 * cuando el cliente paga. El POS solo valida los códigos con la llave PÚBLICA, así que la privada
 * nunca sale de tu computadora: por eso el restaurante no puede fabricar uno ni alargar la licencia.
 *
 *   node scripts/generar-licencia.cjs --cliente "Fruty Lonch" --meses 1
 *   node scripts/generar-licencia.cjs --cliente "Fruty Lonch" --dias 45
 *   node scripts/generar-licencia.cjs --cliente "Fruty Lonch" --meses 1 --llave-admin
 *   node scripts/generar-licencia.cjs --cliente "Fruty Lonch" --expira 2026-12-31
 *   node scripts/generar-licencia.cjs --cliente "Fruty Lonch" --meses 1 --guardar ~/fruty-licencias/codigos/fruty-2026-10.txt
 *
 * --llave-admin genera una llave de administración y la mete dentro del código: ese código instala
 * la llave en la caja, y con ella puedes bloquear y desbloquear todo desde tu laptop
 * (ver docs/LICENCIA.md). Solo hace falta la primera vez; los códigos siguientes la conservan.
 *
 * La llave privada se busca, en este orden:
 *   1) --llave <archivo>
 *   2) la variable FRUTY_LLAVE_PRIVADA
 *   3) fruty-licencias/llave-privada.pem en tu carpeta home
 */
const crypto = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const args = process.argv.slice(2)
const opcion = (nombre, porDefecto = null) => {
  const i = args.indexOf(`--${nombre}`)
  if (i >= 0 && args[i + 1] && !args[i + 1].startsWith('--')) return args[i + 1]
  if (args.includes(`--${nombre}`)) return true
  return porDefecto
}
const bandera = (nombre) => args.includes(`--${nombre}`)

function sumarDias(fecha, dias) {
  const d = new Date(`${fecha}T12:00:00`)
  d.setDate(d.getDate() + dias)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function sumarMeses(fecha, meses) {
  const d = new Date(`${fecha}T12:00:00`)
  const dia = d.getDate()
  d.setDate(1)
  d.setMonth(d.getMonth() + meses)
  // si el mes destino es más corto (31 de enero + 1 mes), se queda en el último día de ese mes
  const ultimo = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()
  d.setDate(Math.min(dia, ultimo))
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const cliente = opcion('cliente', '')
if (cliente === '' || cliente === true) {
  console.error('Falta --cliente "nombre del negocio"')
  process.exit(1)
}

const hoy = (() => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
})()

let expira = opcion('expira')
if (!expira || expira === true) {
  const dias = opcion('dias')
  const meses = opcion('meses', 1)
  if (dias && dias !== true) expira = sumarDias(hoy, Number(dias))
  else expira = sumarMeses(hoy, Number(meses))
}
if (!/^\d{4}-\d{2}-\d{2}$/.test(String(expira))) {
  console.error(`La fecha de vencimiento no está bien: ${expira} (se espera AAAA-MM-DD)`)
  process.exit(1)
}

const llavePrivada = (() => {
  const archivo = opcion('llave')
  if (archivo && archivo !== true) return fs.readFileSync(archivo, 'utf8')
  if (process.env.FRUTY_LLAVE_PRIVADA) return process.env.FRUTY_LLAVE_PRIVADA.replace(/\\n/g, '\n')
  const porDefecto = path.join(os.homedir(), 'fruty-licencias', 'llave-privada.pem')
  if (fs.existsSync(porDefecto)) return fs.readFileSync(porDefecto, 'utf8')
  console.error('No se encontró la llave privada. Usa --llave <archivo> o FRUTY_LLAVE_PRIVADA.')
  process.exit(1)
})()

const quiereAdmin = bandera('llave-admin')
const llaveAdmin = quiereAdmin ? crypto.randomBytes(16).toString('hex') : ''
const payload = { c: String(cliente), e: String(expira) }
if (llaveAdmin !== '') payload.a = crypto.createHash('sha256').update(llaveAdmin, 'utf8').digest('hex')

const cuerpo = Buffer.from(JSON.stringify(payload), 'utf8')
const firma = crypto.sign(null, cuerpo, llavePrivada)
const codigo = `FRUTY-${cuerpo.toString('base64url')}.${firma.toString('base64url')}`

console.log(`\nCliente: ${cliente}`)
console.log(`Vence:   ${expira}`)
console.log('\nCódigo de acceso (se copia de una sola línea; el cliente lo pega en Ajustes → Licencia):\n')
console.log(`\n${codigo}\n`)

const guardar = opcion('guardar')
if (guardar && guardar !== true) {
  fs.writeFileSync(guardar, `${codigo}\n`)
  console.log(`Also guardado en ${guardar}\n`)
}
if (llaveAdmin !== '') {
  // se guarda en el disco porque si se pierde no hay forma de recuperarla: habría que generar otro
  // código con --llave-admin y que el cliente lo pegue otra vez
  const destino = path.join(os.homedir(), 'fruty-licencias', 'llave-admin.txt')
  fs.mkdirSync(path.dirname(destino), { recursive: true })
  fs.writeFileSync(destino, `${llaveAdmin}\n`, { mode: 0o600 })
  console.log('Llave de administración:')
  console.log(`  ${llaveAdmin}`)
  console.log(`  (guardada en ${destino}; scripts/licencia-remota.cjs la usa sola)\n`)
  console.log('Con ella puedes bloquear o desbloquear desde tu laptop:')
  console.log('  curl -X PUT http://IP-DE-LA-CAJA-1:4780/api/license/lock \\')
  console.log(`    -H 'x-fruty-admin: ${llaveAdmin}' -H 'content-type: application/json' \\`)
  console.log(`    -d '{"bloqueada":true}'\n`)
}
console.log('Verifícalo sin abrir nada:')
console.log(`  node scripts/probar-licencia.cjs "$(cat ${guardar && guardar !== true ? guardar : '/dev/stdin'})"\n`)
