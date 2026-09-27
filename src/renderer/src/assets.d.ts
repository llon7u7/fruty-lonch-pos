declare module '*.svg' {
  const source: string
  export default source
}

interface FrutyBridge {
  versions?: { node: string; electron: string }
  port?: string
  /** Modo caja 2: dirección del servidor de la Caja 1. Vacío si esta PC es el servidor. */
  serverUrl?: string
  /** Nombre de esta caja ("Caja 1", "Caja 2") según lo que se eligió en la pantalla de primera vez. */
  caja?: string
  responderPrimeraVez?: (caja: string, url: string) => Promise<{ ok: boolean; error?: string }>
}

interface Window {
  fruty?: FrutyBridge
}
