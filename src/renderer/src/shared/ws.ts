export type WsMessage = Record<string, unknown> & { type: string }

const RECONNECT_DELAY_MS = 2000

export class WsClient {
  private ws: WebSocket | null = null
  private closed = false
  private reconnectTimer: number | null = null
  private listeners = new Set<(msg: WsMessage) => void>()

  constructor(private url: string) {}

  connect(): void {
    this.closed = false
    this.open()
  }

  private open(): void {
    const ws = new WebSocket(this.url)
    this.ws = ws

    ws.onopen = () => this.emit({ type: 'connection', status: 'open' })

    ws.onmessage = (event) => {
      try {
        this.emit(JSON.parse(String(event.data)) as WsMessage)
      } catch {
        // mensaje no JSON ignorado
      }
    }

    ws.onclose = () => {
      this.emit({ type: 'connection', status: 'closed' })
      if (!this.closed) {
        this.reconnectTimer = window.setTimeout(() => this.open(), RECONNECT_DELAY_MS)
      }
    }

    ws.onerror = () => {
      ws.close()
    }
  }

  subscribe(cb: (msg: WsMessage) => void): () => void {
    this.listeners.add(cb)
    return () => {
      this.listeners.delete(cb)
    }
  }

  send(msg: WsMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg))
    }
  }

  private emit(msg: WsMessage): void {
    for (const cb of this.listeners) cb(msg)
  }

  close(): void {
    this.closed = true
    if (this.reconnectTimer !== null) window.clearTimeout(this.reconnectTimer)
    this.ws?.close()
  }
}

export function dialWs(): WsClient {
  const proto = window.location.protocol === 'https:' ? 'wss' : 'ws'
  // En desarrollo el renderer lo sirve Vite (:5173) y /ws tendría que pasar por su proxy hacia
  // el servidor embebido. Ese proxy se queja con EPIPE/ECONNRESET en la terminal cada vez que la
  // app se reinicia, así que la app de escritorio (que sí tiene preload) va directo al puerto real.
  const port = window.fruty?.port
  if (port) return new WsClient(`${proto}://127.0.0.1:${port}/ws`)
  return new WsClient(`${proto}://${window.location.host}/ws`)
}