declare module '*.svg' {
  const source: string
  export default source
}

interface FrutyBridge {
  versions?: { node: string; electron: string }
  port?: string
  /** Modo caja 2: dirección del servidor de la Caja 1. Vacío si esta PC es el servidor. */
  serverUrl?: string
}

interface Window {
  fruty?: FrutyBridge
}
