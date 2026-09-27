import { contextBridge, ipcRenderer } from 'electron'

const portArg = process.argv.find((arg) => arg.startsWith('--fruty-port='))
// En la Caja 2 la app no tiene servidor propio: le pasamos la dirección del servidor de la Caja 1
// para poder mostrarla en Ajustes y dejar claro a qué equipo está pegada esta caja.
const serverArg = process.argv.find((arg) => arg.startsWith('--fruty-server='))
// El nombre de la caja lo decidió la pantalla "¿qué caja eres?" y viaja con la app, para que
// cada venta quede atribuida sin que nadie tenga que configurarlo en el navegador.
const cajaArg = process.argv.find((arg) => arg.startsWith('--fruty-caja='))

contextBridge.exposeInMainWorld('fruty', {
  versions: {
    node: process.versions.node,
    electron: process.versions.electron
  },
  port: portArg ? portArg.slice('--fruty-port='.length) : '',
  serverUrl: serverArg ? serverArg.slice('--fruty-server='.length) : '',
  caja: cajaArg ? cajaArg.slice('--fruty-caja='.length) : '',
  responderPrimeraVez: (caja: string, url: string) => ipcRenderer.invoke('fruty:primera-vez', caja, url)
})
