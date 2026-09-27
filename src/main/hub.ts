import type { Server } from 'node:http'
import { WebSocketServer, WebSocket } from 'ws'

export class WsHub {
  private clients = new Set<WebSocket>()
  private wss = new WebSocketServer({ noServer: true })
  private heartbeat: NodeJS.Timeout

  constructor(server: Server) {
    server.on('upgrade', (req, socket, head) => {
      const pathname = new URL(req.url ?? '/', 'http://localhost').pathname
      if (pathname === '/ws') {
        this.wss.handleUpgrade(req, socket, head, (ws) => this.wss.emit('connection', ws, req))
      } else {
        socket.destroy()
      }
    })
    this.wss.on('connection', (ws) => {
      ws.on('error', () => undefined)
      ws.on('close', () => {
        this.clients.delete(ws)
      })
      this.clients.add(ws)
      ws.send(JSON.stringify({ type: 'hello', time: new Date().toISOString() }))
    })
    this.heartbeat = setInterval(() => {
      this.broadcast({ type: 'heartbeat' })
    }, 25000)
    this.heartbeat.unref()
  }

  broadcast(msg: unknown): void {
    const data = JSON.stringify(msg)
    for (const ws of this.clients) {
      if (ws.readyState === WebSocket.OPEN) ws.send(data)
    }
  }

  close(): void {
    clearInterval(this.heartbeat)
    this.wss.close()
    for (const ws of this.clients) ws.close()
  }
}