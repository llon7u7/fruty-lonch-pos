import { app, BrowserWindow, shell } from 'electron'
import path from 'node:path'
import { resolveServerUrl } from './client-mode'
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

function createWindow(port: number, serverUrl: string): void {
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
      // en modo cliente no hay servidor local: el preload no recibe puerto
      additionalArguments: modoCliente
        ? [`--fruty-server=${serverUrl}`]
        : [`--fruty-port=${port}`],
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

app.whenReady().then(async () => {
  const dirs = resolveDirs()
  const serverUrl = resolveServerUrl(dirs.userData, process.argv, process.env['FRUTY_SERVER_URL'])

  if (serverUrl !== '') {
    console.log(`[fruty] modo caja 2 (cliente): usando el servidor ${serverUrl}`)
    createWindow(4780, serverUrl)
  } else {
    const running = await startServer(dirs)
    createWindow(running.port, '')
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow(running.port, '')
    })
  }
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
