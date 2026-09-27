/**
 * Estado de conexión con el servidor. Lo alimenta la revisión periódica de /api/health en POSApp
 * (cada 5 s) y lo consultan las pantallas: sin servidor no se puede cobrar, aunque la pantalla
 * siga abierta. En la Caja 2 es la única forma de enterarse rápido si se apagó la Caja 1.
 */
type Listener = (online: boolean) => void

const listeners = new Set<Listener>()
let online = true

export function setOnline(value: boolean): void {
  if (value === online) return
  online = value
  for (const cb of listeners) cb(online)
}

export function isOnline(): boolean {
  return online
}

export function onConnection(cb: Listener): () => void {
  listeners.add(cb)
  return () => {
    listeners.delete(cb)
  }
}
