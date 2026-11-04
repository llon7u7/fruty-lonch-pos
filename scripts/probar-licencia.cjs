#!/usr/bin/env node
/**
 * Revisa un código de acceso sin abrir el POS (firma válida, fecha, cliente). Útil para no
 * contestarle al cliente "pruébalo" sin probarlo antes.
 *
 *   node scripts/probar-licencia.cjs "FRUTY-...."
 *   node scripts/probar-licencia.cjs --licer            (la licencia que está en la base de datos)
 */
const crypto = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const publica = fs
  .readFileSync(path.join(__dirname, '..', 'src', 'main', 'license-public-key.ts'), 'utf8')
  .match(/'([A-Za-z0-9+/=]{40,})'/)[1]

function revisar(pegado) {
  // sin mayúsculas: el cuerpo es base64 y distinguir mayúsculas de minúsculas
  const limpio = pegado.trim().replace(/\s+/g, '')
  if (limpio.slice(0, 6).toUpperCase() !== 'FRUTY-') return { ok: false, error: 'no empieza con FRUTY-' }
  const partes = limpio.slice(6).split('.')
  if (partes.length !== 2) return { ok: false, error: 'le falta la parte de la firma' }
  const bytes = Buffer.from(partes[0], 'base64url')
  const ok = crypto.verify(
    null,
    bytes,
    crypto.createPublicKey({ key: Buffer.from(publica, 'base64'), format: 'der', type: 'spki' }),
    Buffer.from(partes[1], 'base64url')
  )
  if (!ok) return { ok: false, error: 'la firma no cuadra: el código fue inventado o va cortado' }
  const payload = JSON.parse(bytes.toString('utf8'))
  return { ok: true, payload }
}

if (process.argv.includes('--licer') || process.argv.includes('--licencia')) {
  const { DatabaseSync } = require('node:sqlite')
  const base = path.join(os.homedir(), '.config', 'fruty-lonch-pos', 'fruty-pos.db')
  const fila = new DatabaseSync(base, { readOnly: true }).prepare('SELECT * FROM license WHERE id = 1').get()
  console.log(JSON.stringify(fila, null, 2))
  process.exit(0)
}

const codigo = process.argv[2] ?? ''
if (codigo === '') {
  console.error('Pega el código: node scripts/probar-licencia.cjs "FRUTY-..."')
  process.exit(1)
}
const r = revisar(codigo)
if (!r.ok) {
  console.error(`Código NO válido: ${r.error}`)
  process.exit(1)
}
const hoy = new Date()
const f = new Date(`${r.payload.e}T12:00:00`)
const dias = Math.round((f - hoy) / 86_400_000)
console.log(`Código válido. Cliente: ${r.payload.c}`)
console.log(`Vence: ${r.payload.e} (${dias >= 0 ? `faltan ${dias} días` : `venció hace ${-dias} días`})`)
console.log(r.payload.a ? 'Trae llave de administración: sí' : 'Trae llave de administración: no')
