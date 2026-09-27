import { app, BrowserWindow, ipcMain, shell } from 'electron'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { clientConfigPath, normalizeServerUrl, resolveServerUrl } from './client-mode'
import {
  CAJA_DOS,
  CAJA_UNO,
  clearServerConfig,
  primeraVezHtml,
  readRegisterConfig,
  writeRegisterConfig,
  writeServerConfig
} from './first-run'
import { startServer, type ServerDirs } from './server'

interface ServerDirsWithUserData extends ServerDirs {
  userData: string
}

function resolveDirs(): ServerDirsWithUserData {
  const userData = app.getPath('userData')
  return {
    userData,
    dataDir: process.env['FRUTY_DATA_DIR'] ?? userData,
    staticDir: process.env['FRUTY_STATIC_DIR'] ?? path.join(app.getAppPath(), 'out', 'renderer'),
    templatesDir: path.join(userData, 'templates')
  }
}

function paginaSinConexion(servidor: string): string {
  const destino = servidor.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '%22')
  return `<!doctype html><html lang="es"><head><meta charset="utf-8">
<title>Fruty Lonch — sin conexión</title><style>
body{font-family:system-ui,sans-serif;background:#fdf6ec;color:#4a312c;display:flex;align-items:center;
justify-content:center;height:100vh;margin:0;text-align:center}
div{max-width:520px;padding:2rem}h1{font-size:1.6rem;margin:0 0 .5rem}
p{color:#684027;line-height:1.5}.url{font-family:monospace;font-weight:700}a{margin-top:1.2rem;display:inline-block;background:#2f6b4f;color:#fff;
border-radius:12px;padding:.9rem 1.6rem;font-size:1rem;font-weight:700;text-decoration:none}
</style></head><body><div>
<h1>No se pudo conectar con el servidor</h1>
<p class="url">${destino}</p>
<p>Revisa que la Caja 1 esté encendida y que esta computadora esté en la misma red.
Mientras no haya servidor no se pueden cobrar pedidos.</p>
<a href="${destino}/">Reintentar</a>
</div></body></html>`
}

function createWindow(port: number, serverUrl: string, caja: string): void {
  cambiandoDeCaja = false
  const modoCliente = serverUrl !== ''
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: '#fdf6ec',
    title: 'Fruty Lonch — Punto de Venta',
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      // el nombre de la caja viaja siempre; el puerto solo existe si esta PC es el servidor
      additionalArguments: modoCliente
        ? [`--fruty-server=${serverUrl}`, `--fruty-caja=${caja}`]
        : [`--fruty-port=${port}`, `--fruty-caja=${caja}`],
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  })

  win.on('ready-to-show', () => win.show())
  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url)
    return { action: 'deny' }
  })

  if (modoCliente) {
    // Cualquier error de red muestra la pantalla de "sin conexión" con botón de reintento:
    // la venta queda bloqueada hasta que la Caja 1 responda.
    win.webContents.on('did-fail-load', () => {
      win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(paginaSinConexion(serverUrl))}`)
    })
  }

  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (!modoCliente && devUrl) {
    win.loadURL(devUrl)
  } else {
    win.loadURL(modoCliente ? `${serverUrl}/` : `http://127.0.0.1:${port}/`)
  }
}

/** Pantalla de "¿qué caja eres?". Se muestra una sola vez, antes de levantar cualquier servidor. */
function createFirstRunWindow(dirs: ServerDirsWithUserData): void {
  const win = new BrowserWindow({
    width: 680,
    height: 600,
    show: false,
    resizable: false,
    autoHideMenuBar: true,
    backgroundColor: '#fdf6ec',
    title: 'Fruty Lonch — ¿qué caja eres?',
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  })
  win.once('ready-to-show', () => win.show())
  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url)
    return { action: 'deny' }
  })
  const archivo = clientConfigPath(dirs.userData)
  const html = primeraVezHtml(existsSync(archivo) ? resolveServerUrl(dirs.userData, [], undefined) : '')
  win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`)
}

/**
 * Cuando la respuesta es "Caja 1" se destruye la pantalla inicial y enseguida se
 * abre el POS. Sin esta bandera, `window-all-closed` interpretaría ese hueco como
 * "el usuario cerró todo" y cerraría la app a media ejecución.
 */
let cambiandoDeCaja = false

function mostrarFatal(titulo: string, detalle: string): void {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const win = new BrowserWindow({
    width: 560,
    height: 320,
    title: 'Fruty Lonch',
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: false }
  })
  win.loadURL(
    `data:text/html;charset=utf-8,${encodeURIComponent(
      `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${esc(titulo)}</title>
      <style>body{font-family:system-ui;background:#f6f4f1;margin:0;padding:40px;color:#3a2a20}
      h1{font-size:20px;margin:0 0 12px}pre{background:#fff;border:1px solid #e3d9cf;border-radius:8px;
      padding:14px;white-space:pre-wrap;font-size:13px}</style></head>
      <body><h1>${esc(titulo)}</h1><pre>${esc(detalle)}</pre>
      <p>Cierra esta ventana y vuelve a abrir la aplicación.</p></body></html>`
    )}`
  )
}

/** `iniciar()` sin excepciones sueltas: si algo falla, el usuario tiene que verlo. */
async function arrancar(dirs: ServerDirsWithUserData): Promise<void> {
  try {
    await iniciar(dirs)
  } catch (e) {
    const mensaje = e instanceof Error ? e.message : String(e)
    console.error('[fruty] no se pudo arrancar:', mensaje)
    mostrarFatal('No se pudo arrancar el sistema', mensaje)
  }
}

ipcMain.handle('fruty:primera-vez', (_event, caja: unknown, url: unknown) => {
  const dirs = resolveDirs()
  const nombre = typeof caja === 'string' ? caja.trim() : ''
  if (nombre !== CAJA_UNO && nombre !== CAJA_DOS) return { ok: false, error: 'Elige una de las dos cajas' }

  if (nombre === CAJA_DOS) {
    const destino = normalizeServerUrl(typeof url === 'string' ? url : '')
    if (destino === '') return { ok: false, error: 'Escribe la dirección de la Caja 1 (ejemplo: http://192.168.1.78:4780)' }
    writeServerConfig(dirs.userData, destino)
    writeRegisterConfig(dirs.userData, nombre)
    console.log(`[fruty] ${nombre}: se guardó la dirección de la Caja 1 (${destino}), reiniciando`)
    // La respuesta sale primero: si la app muere antes de contestar, la pantalla de "¿qué caja eres?"
    // se quedaría mostrando un error en una ventana que ya no existe.
    setTimeout(() => {
      app.relaunch()
      app.quit()
    }, 250)
    return { ok: true }
  }

  clearServerConfig(dirs.userData)
  writeRegisterConfig(dirs.userData, nombre)
  console.log(`[fruty] ${nombre}: esta computadora guarda los datos`)
  setTimeout(() => {
    cambiandoDeCaja = true
    for (const w of BrowserWindow.getAllWindows()) w.destroy()
    void arrancar(resolveDirs())
  }, 250)
  return { ok: true }
})

async function iniciar(dirs: ServerDirsWithUserData): Promise<void> {
  const serverUrl = resolveServerUrl(dirs.userData, process.argv, process.env['FRUTY_SERVER_URL'])
  const caja = readRegisterConfig(dirs.userData)?.caja ?? ''
  console.log(`[fruty] esta caja es "${caja || 'sin definir'}"; sus datos están en ${dirs.dataDir}`)

  if (serverUrl !== '') {
    console.log(`[fruty] modo caja 2 (cliente): usando el servidor ${serverUrl}`)
    createWindow(4780, serverUrl, caja)
    return
  }
  const running = await startServer(dirs)
  createWindow(running.port, '', caja)
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow(running.port, '', caja)
  })
}

app.whenReady().then(async () => {
  const dirs = resolveDirs()
  // Sin `caja.json` todavía no sabemos si esta computadora guarda los datos o se pega a otra:
  // preguntar antes de levantar el servidor es lo que evita dos bases de datos conviviendo.
  if (readRegisterConfig(dirs.userData) === null) {
    createFirstRunWindow(dirs)
    return
  }
  await arrancar(dirs)
})

app.on('window-all-closed', () => {
  if (cambiandoDeCaja) return
  if (process.platform !== 'darwin') app.quit()
})
