#!/usr/bin/env node
/**
 * Administra los usuarios del panel remoto de oficina (solo lectura).
 *
 *   node scripts/panel-usuario.cjs lista
 *   node scripts/panel-usuario.cjs agregar maria
 *   node scripts/panel-usuario.cjs contrasena maria
 *   node scripts/panel-usuario.cjs quitar maria
 *
 * Opciones:  --datos <carpeta>   carpeta con fruty-pos.db (si no, la busca sola)
 * Los cambios de usuarios surten efecto al momento; los de puerto/host piden reiniciar el POS.
 * La contraseña se pide sin mostrarla. Para automatizar: variable de entorno PANEL_PASSWORD.
 */
const { randomBytes, scryptSync } = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const readline = require('node:readline')
const { Writable } = require('node:stream')

const FILE = 'panel-remoto.json'
const DB = 'fruty-pos.db'

function arg(name) {
  const i = process.argv.indexOf(name)
  return i >= 0 ? process.argv[i + 1] : undefined
}

function dataDir() {
  const given = arg('--datos') || process.env.FRUTY_DATA_DIR
  if (given) return path.resolve(given)
  const home = os.homedir()
  const appData = process.env.APPDATA || path.join(home, 'AppData', 'Roaming')
  const candidates = [
    path.join(home, '.fruty-lonch-pos'),
    path.join(appData, 'Fruty Lonch POS'),
    path.join(appData, 'fruty-lonch-pos'),
    path.join(home, 'Library', 'Application Support', 'Fruty Lonch POS'),
    path.join(home, 'Library', 'Application Support', 'fruty-lonch-pos'),
    path.join(home, '.config', 'Fruty Lonch POS'),
    path.join(home, '.config', 'fruty-lonch-pos')
  ].filter((d) => fs.existsSync(path.join(d, DB)))
  if (candidates.length === 1) return candidates[0]
  console.error(
    candidates.length === 0
      ? `No encontré ${DB}. Indica la carpeta con --datos (el POS la imprime al arrancar: "sus datos están en ...").`
      : `Encontré varias carpetas con datos:\n  ${candidates.join('\n  ')}\nIndica cuál con --datos.`
  )
  process.exit(1)
}

function load(file) {
  try {
    const cfg = JSON.parse(fs.readFileSync(file, 'utf8'))
    cfg.users = Array.isArray(cfg.users) ? cfg.users : []
    return cfg
  } catch {
    return { port: 4781, host: 'auto', session_hours: 8, users: [] }
  }
}

function save(file, cfg) {
  const tmp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(cfg, null, 2) + '\n', { mode: 0o600 })
  fs.renameSync(tmp, file)
}

function hash(password) {
  const salt = randomBytes(16).toString('hex')
  return `${salt}:${scryptSync(password, salt, 64).toString('hex')}`
}

function askHidden(question) {
  return new Promise((resolve) => {
    let muted = false
    const out = new Writable({ write(chunk, enc, cb) { if (!muted) process.stdout.write(chunk, enc); cb() } })
    const rl = readline.createInterface({ input: process.stdin, output: out, terminal: true })
    process.stdout.write(question)
    muted = true
    rl.question('', (answer) => { muted = false; process.stdout.write('\n'); rl.close(); resolve(answer) })
  })
}

async function readPassword() {
  if (process.env.PANEL_PASSWORD) return process.env.PANEL_PASSWORD
  if (!process.stdin.isTTY) { console.error('Sin terminal interactiva: usa la variable PANEL_PASSWORD.'); process.exit(1) }
  const a = await askHidden('Contraseña (mínimo 10 caracteres): ')
  const b = await askHidden('Repítela: ')
  if (a !== b) { console.error('Las contraseñas no coinciden.'); process.exit(1) }
  return a
}

function validUser(name) {
  return typeof name === 'string' && /^[A-Za-z0-9._-]{3,32}$/.test(name)
}

async function main() {
  const [cmd, name] = process.argv.slice(2).filter((a, i, all) => !a.startsWith('--') && all[i - 1] !== '--datos')
  const dir = dataDir()
  const file = path.join(dir, FILE)
  const cfg = load(file)
  const find = (n) => cfg.users.findIndex((u) => u.username.toLowerCase() === String(n).toLowerCase())

  if (cmd === 'lista') {
    console.log(`Carpeta de datos: ${dir}`)
    console.log(`Puerto ${cfg.port} · host ${cfg.host} · sesión ${cfg.session_hours} h`)
    console.log(cfg.users.length ? cfg.users.map((u) => `  - ${u.username}`).join('\n') : '  (sin usuarios: el panel está desactivado)')
    return
  }
  if (!['agregar', 'contrasena', 'quitar'].includes(cmd) || !validUser(name)) {
    console.error('Uso: panel-usuario.cjs <lista | agregar | contrasena | quitar> <usuario> [--datos carpeta]\nEl usuario: 3 a 32 letras, números, punto, guion o guion bajo.')
    process.exit(1)
  }
  const i = find(name)
  if (cmd === 'quitar') {
    if (i < 0) { console.error(`No existe el usuario "${name}".`); process.exit(1) }
    cfg.users.splice(i, 1)
    save(file, cfg)
    console.log(`Usuario "${name}" eliminado. Sus sesiones abiertas dejan de funcionar al instante.`)
    return
  }
  if (cmd === 'agregar' && i >= 0) { console.error(`Ya existe "${name}". Para cambiar su contraseña usa: contrasena ${name}`); process.exit(1) }
  if (cmd === 'contrasena' && i < 0) { console.error(`No existe el usuario "${name}".`); process.exit(1) }
  const password = await readPassword()
  if (password.length < 10) { console.error('La contraseña debe tener al menos 10 caracteres.'); process.exit(1) }
  if (cmd === 'agregar') cfg.users.push({ username: name, password: hash(password) })
  else cfg.users[i].password = hash(password)
  save(file, cfg)
  console.log(cmd === 'agregar' ? `Usuario "${name}" creado.` : `Contraseña de "${name}" actualizada.`)
  console.log(`Archivo: ${file}\nSi el POS ya estaba abierto y es la primera vez que se crea un usuario, reinícialo para que el panel arranque.`)
}

main().catch((e) => { console.error(e.message || e); process.exit(1) })
