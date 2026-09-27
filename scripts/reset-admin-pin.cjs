#!/usr/bin/env node
// Rescate del PIN: si alguien olvida su PIN y no puede entrar al POS,
// con esto se deja el del administrador en 1234 (o el que se indique).
//   node scripts/reset-admin-pin.cjs [PIN] [dataDir]
const { DatabaseSync } = require('node:sqlite')
const { scryptSync, randomBytes } = require('node:crypto')
const path = require('path')

const pin = (process.argv[2] || '1234').trim()
const dataDir = process.argv[3] || process.env.FRUTY_DATA_DIR || path.join(process.env.HOME || '.', '.config/fruty-lonch-pos')

if (!/^\d{4,6}$/.test(pin)) {
  console.error('El PIN debe tener de 4 a 6 números')
  process.exit(1)
}

const dbPath = path.join(dataDir, 'fruty-pos.db')
let db
try {
  db = new DatabaseSync(dbPath)
} catch (err) {
  console.error(`No se pudo abrir ${dbPath}: ${err.message}`)
  console.error('Cierra el sistema antes de correr esto.')
  process.exit(1)
}

const columnas = db.prepare('PRAGMA table_info(users)').all()
if (columnas.length === 0) {
  console.error('Esa base todavía no tiene la tabla de personal (¿versión vieja?).')
  process.exit(1)
}

const admin =
  db.prepare("SELECT id, name FROM users WHERE role = 'admin' ORDER BY id LIMIT 1").get() ||
  db.prepare('SELECT id, name FROM users ORDER BY id LIMIT 1').get()

if (!admin) {
  const salt = randomBytes(16).toString('hex')
  db.prepare('INSERT INTO users (name, pin_hash, pin_salt, role, created_at) VALUES (?, ?, ?, ?, ?)').run(
    'Administrador',
    scryptSync(pin, salt, 64).toString('hex'),
    salt,
    'admin',
    new Date().toISOString()
  )
  console.log(`Se creó el usuario Administrador con PIN ${pin}`)
} else {
  const salt = randomBytes(16).toString('hex')
  db.prepare('UPDATE users SET pin_hash = ?, pin_salt = ?, is_active = 1 WHERE id = ?').run(
    scryptSync(pin, salt, 64).toString('hex'),
    salt,
    admin.id
  )
  console.log(`PIN de ${admin.name} actualizado a ${pin}`)
}
db.close()
