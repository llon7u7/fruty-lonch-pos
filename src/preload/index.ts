import { contextBridge } from 'electron'

const portArg = process.argv.find((arg) => arg.startsWith('--fruty-port='))
// En la Caja 2 la app no tiene servidor propio: le pasamos la dirección del servidor de la Caja 1
// para poder mostrarla en Ajustes y dejar claro a qué equipo está pegada esta caja.
const serverArg = process.argv.find((arg) => arg.startsWith('--fruty-server='))

contextBridge.exposeInMainWorld('fruty', {
  versions: {
    node: process.versions.node,
    electron: process.versions.electron
  },
  port: portArg ? portArg.slice('--fruty-port='.length) : '',
  serverUrl: serverArg ? serverArg.slice('--fruty-server='.length) : ''
})
