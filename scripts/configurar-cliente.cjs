#!/usr/bin/env node
// Prepara esta computadora como CAJA 2 (cliente del servidor de la Caja 1).
//   node scripts/configurar-cliente.cjs http://192.168.1.50:4780
// Deja el archivo fruty-server.json en la carpeta de datos de la app. Para volver a
// convertirla en servidor, borra ese archivo.
const { mkdirSync, writeFileSync, existsSync, unlinkSync } = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const entrada = process.argv[2] || process.env.FRUTY_SERVER_URL || ''
const dataDir =
  process.env.FRUTY_DATA_DIR ||
  (process.platform === 'win32'
    ? path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'fruty-lonch-pos')
    : process.platform === 'darwin'
      ? path.join(os.homedir(), 'Library', 'Application Support', 'fruty-lonch-pos')
      : path.join(os.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'fruty-lonch-pos'))

const destino = path.join(dataDir, 'fruty-server.json')

if (entrada.trim() === '' || entrada === 'servidor') {
  if (existsSync(destino)) {
    unlinkSync(destino)
    console.log(`Quitado el modo cliente (${destino}). Esta computadora vuelve a ser el servidor.`)
  } else {
    console.log('Esta computadora ya es el servidor (no hay fruty-server.json).')
  }
  process.exit(0)
}

const url = entrada.trim().replace(/\/+$/, '')
if (!/^https?:\/\//.test(url)) {
  console.error('La dirección debe empezar con http:// o https://  (ejemplo: http://192.168.1.50:4780)')
  process.exit(1)
}

mkdirSync(dataDir, { recursive: true })
writeFileSync(destino, JSON.stringify({ server: url }, null, 2))
console.log(`Esta computadora quedó como CAJA 2 (cliente) de ${url}`)
console.log(`Archivo: ${destino}`)
console.log('Para deshacerlo: node scripts/configurar-cliente.cjs servidor')
