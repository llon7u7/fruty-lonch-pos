import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs'
import { createServer, type Server } from 'node:http'
import express from 'express'
import { Db } from './db'
import { getSettings } from './settings'
import { PrinterService } from './printer'
import { ensureDefaultTheme } from './themes'
import { createApiRouter, type ServerDirs } from './api'
import { WsHub } from './hub'

export { WsHub, type ServerDirs }
export const DEFAULT_PORT = 4780

function backupDatabase(db: Db, dataDir: string): void {
  const source = path.join(dataDir, 'fruty-pos.db')
  if (!fs.existsSync(source)) return
  db.exec('PRAGMA wal_checkpoint(PASSIVE)')
  const backupDir = path.join(dataDir, 'backups')
  fs.mkdirSync(backupDir, { recursive: true })
  const stamp = new Date().toISOString().replace(/[.:]/g, '-')
  fs.copyFileSync(source, path.join(backupDir, `fruty-pos-${stamp}.db`))
  const backups = fs.readdirSync(backupDir)
    .filter((name) => name.endsWith('.db'))
    .sort()
  for (const old of backups.slice(0, -30)) fs.rmSync(path.join(backupDir, old), { force: true })
}

export interface RunningServer {
  port: number
  server: Server
  /** Segundo puerto, solo de lectura, para el menú de los clientes (ver buildPublicApp). */
  publicPort: number | null
  publicServer: Server | null
  db: Db
  dbPath: string
  hub: WsHub
  printer: PrinterService
}

interface AppBundle {
  app: ReturnType<typeof express>
  server: Server
  hub: WsHub
}

/**
 * Lo único que el menú público necesita leer. Todo lo demás (pedidos, turnos, catálogo, ajustes
 * que escriben) responde 404 aquí, y los métodos distintos de GET/HEAD se rechazan: así, aunque
 * este puerto quede abierto a internet, el POS no está al alcance.
 */
const RUTAS_PUBLICAS = [/^\/?theme$/, /^\/?daily-menu$/, /^\/?settings$/, /^\/?health$/, /^\/?info$/]

function buildPublicApp(db: Db, dirs: ServerDirs, printer: PrinterService, hub: WsHub): Server {
  const app = express()
  // A propósito no se conecta el WsHub: aquí no hay WebSocket, así que nadie ve pedidos en vivo.
  const server = createServer(app)

  app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.status(405).json({ ok: false, error: 'Este puerto solo sirve el menú' })
      return
    }
    next()
  })
  app.use(
    '/api',
    (req, res, next) => {
      if (RUTAS_PUBLICAS.some((ruta) => ruta.test(req.path))) {
        next()
        return
      }
      res.status(404).json({ ok: false, error: 'No disponible' })
    },
    createApiRouter(db, dirs, printer, hub)
  )
  app.use('/files', express.static(path.join(dirs.dataDir, 'uploads')))

  app.use((req, res, next) => {
    if (req.path.startsWith('/assets/')) {
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
    } else {
      res.setHeader('Cache-Control', 'no-cache, must-revalidate')
    }
    next()
  })

  // A proposito NO se sirve la carpeta completa con express.static: eso pondria el index.html
  // tambien en la raiz y el POS quedaria accesible en este puerto. Solo /assets (el JS y el CSS
  // del menu) y /menu.
  app.use('/assets', express.static(path.resolve(dirs.staticDir, 'assets')))
  const indexHtml = path.resolve(dirs.staticDir, 'index.html')
  const staticExists = fs.existsSync(indexHtml)
  app.use((req, res) => {
    if (staticExists && (req.path === '/menu' || req.path.startsWith('/menu/'))) {
      res.sendFile(indexHtml)
      return
    }
    res.status(404).json({ ok: false, error: 'Solo esta el menu en este puerto' })
  })

  return server
}

function buildApp(db: Db, dirs: ServerDirs, printer: PrinterService): AppBundle {
  const app = express()
  app.use(express.json({ limit: '8mb' }))
  const server = createServer(app)
  const hub = new WsHub(server)
  app.use('/api', createApiRouter(db, dirs, printer, hub))
  app.use('/files', express.static(path.join(dirs.dataDir, 'uploads')))

  app.use((req, res, next) => {
    if (req.path.startsWith('/assets/')) {
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
    } else {
      res.setHeader('Cache-Control', 'no-cache, must-revalidate')
    }
    next()
  })

  const staticExists = fs.existsSync(path.resolve(dirs.staticDir, 'index.html'))
  if (staticExists) {
    app.use(express.static(dirs.staticDir))
  }

  app.use((req, res) => {
    if (req.path.startsWith('/api')) {
      res.status(404).json({ ok: false, error: 'Ruta no encontrada' })
      return
    }
    if (staticExists) {
      res.sendFile(path.resolve(dirs.staticDir, 'index.html'))
      return
    }
    res
      .status(200)
      .send(
        `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Fruty Lonch</title></head>
        <body style="font-family:system-ui;background:#fdf6ec;color:#212121;padding:2rem">
        <h1>Fruty Lonch</h1>
        <p>Servidor corriendo. En modo desarrollo abre la aplicación desde la ventana de Electron.</p>
        <p>Pantallas web (una vez construido el renderer): <a href="/menu">/menu</a> · <a href="/pedidos">/pedidos</a></p>
        <p>API: <a href="/api/health">/api/health</a></p>
        </body></html>`
      )
  })

  return { app, server, hub }
}

/** Levanta el segundo puerto (solo menú). Escucha en el puerto pedido; null si no se pudo. */
function startPublicMenu(
  db: Db,
  dirs: ServerDirs,
  printer: PrinterService,
  hub: WsHub,
  port: number
): Promise<{ port: number; server: Server } | null> {
  const server = buildPublicApp(db, dirs, printer, hub)
  return new Promise((resolve) => {
    server.once('error', (err: NodeJS.ErrnoException) => {
      console.error('[fruty] no se pudo abrir el puerto del menu público:', err.message)
      resolve(null)
    })
    server.listen(port, '0.0.0.0', () => resolve({ port, server }))
  })
}

export function startServer(dirs: ServerDirs, port = DEFAULT_PORT): Promise<RunningServer> {
  ensureDefaultTheme(dirs.templatesDir)
  const db = Db.open(dirs.dataDir)
  backupDatabase(db, dirs.dataDir)
  const ajustes = getSettings(db)
  const printer = new PrinterService(ajustes.printer)
  const { server, hub } = buildApp(db, dirs, printer)

  return new Promise((resolve, reject) => {
    const tryListen = (attempt: number) => {
      server.once('error', (err: NodeJS.ErrnoException) => {
        if (err.code === 'EADDRINUSE' && attempt < 10) {
          tryListen(attempt + 1)
        } else {
          server.close()
          reject(err)
        }
      })
      server.listen(port + attempt, '0.0.0.0', () => {
        const publicPort = ajustes.public_menu_enabled
          ? ajustes.public_menu_port
          : 0
        const terminado = publicPort > 0
          ? startPublicMenu(db, dirs, printer, hub, publicPort)
          : Promise.resolve(null)
        void terminado.then((publico) => {
          if (publico) console.log(`[fruty] menu publico en http://0.0.0.0:${publico.port}/menu`)
          resolve({
            port: port + attempt,
            server,
            publicPort: publico?.port ?? null,
            publicServer: publico?.server ?? null,
            db,
            dbPath: path.join(dirs.dataDir, 'fruty-pos.db'),
            hub,
            printer
          })
        })
      })
    }
    tryListen(0)
  })
}

function runStandalone(): void {
  const home = os.homedir()
  const dataDir = process.env['FRUTY_DATA_DIR'] ?? path.join(home, '.fruty-lonch-pos')
  const staticDir = process.env['FRUTY_STATIC_DIR'] ?? path.join(process.cwd(), 'out', 'renderer')
  const templatesDir = process.env['FRUTY_TEMPLATES_DIR'] ?? path.join(dataDir, 'templates')
  const port = Number(process.env['FRUTY_PORT'] ?? DEFAULT_PORT)

  startServer({ dataDir, staticDir, templatesDir }, port)
    .then((running) => {
      console.log(`[fruty] servidor listo en http://0.0.0.0:${running.port}`)
      console.log(`[fruty] base de datos en ${running.dbPath}`)
    })
    .catch((err) => {
      console.error('[fruty] error al iniciar el servidor:', err)
      process.exit(1)
    })
}

if (process.env['FRUTY_STANDALONE'] === '1') {
  runStandalone()
}