import express, { type NextFunction, type Request, type Response } from 'express'
import type { Server } from 'node:http'
import { networkInterfaces } from 'node:os'
import path from 'node:path'
import { PanelAuth } from './auth'
import { checkPassword, createUserStore, readPanelConfig } from './config'
import { toCsv, type Cell } from './csv'
import { PanelError, PanelReader, isISODate, todayLocalISO } from './reader'
import { PAGE_CSS, PAGE_HTML, PAGE_JS } from './ui'
import { PanelWriter } from './writer'

const COOKIE = 'fruty_panel'
const LOG = '[panel-remoto]'

export interface RemotePanel {
  close(): void
}

/** IPv4 de la interfaz de Tailscale: su rango es 100.64.0.0/10 (100.64.x.x a 100.127.x.x). */
export function tailscaleAddress(): string | null {
  for (const addrs of Object.values(networkInterfaces())) {
    for (const a of addrs ?? []) {
      if (a.family !== 'IPv4') continue
      const [first, second] = a.address.split('.').map(Number)
      if (first === 100 && second >= 64 && second <= 127) return a.address
    }
  }
  return null
}

function cookieOf(req: Request): string | null {
  const raw = req.headers.cookie
  if (!raw) return null
  for (const part of raw.split(';')) {
    const i = part.indexOf('=')
    if (i > 0 && part.slice(0, i).trim() === COOKIE) return part.slice(i + 1).trim()
  }
  return null
}

function ok(res: Response, data: unknown): void {
  res.json({ ok: true, data })
}

function fail(res: Response, status: number, error: string): void {
  res.status(status).json({ ok: false, error })
}

function csv(res: Response, name: string, rows: Cell[][]): void {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8')
  res.setHeader('Content-Disposition', `attachment; filename="${name}"`)
  res.send(toCsv(rows))
}

function intParam(value: unknown): number | null {
  if (typeof value !== 'string' || !/^\d{1,9}$/.test(value)) return null
  return Number(value)
}

const METHODS: Record<string, string> = { cash: 'Efectivo', card: 'Tarjeta', transfer: 'Transferencia', nota: 'Nota (comedor)', dollar: 'Dólares' }
const method = (m: unknown): string => METHODS[String(m)] ?? String(m)

function createApp(dataDir: string, reader: PanelReader, writer: PanelWriter, sessionHours: number): express.Express {
  const users = createUserStore(dataDir)
  const auth = new PanelAuth(sessionHours * 3600 * 1000)
  const app = express()
  app.disable('x-powered-by')

  // Cabeceras de seguridad: nada de scripts ni estilos en línea, nada de iframes, nada de caché.
  app.use((_req, res, next) => {
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
    )
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('X-Frame-Options', 'DENY')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Cache-Control', 'no-store')
    next()
  })

  // Las únicas escrituras permitidas son las dos eliminaciones autenticadas del panel.
  app.use((req, res, next) => {
    const isAuthPost = req.method === 'POST' && (req.path === '/api/login' || req.path === '/api/logout')
    const isAllowedDelete =
      req.method === 'DELETE' && (/^\/api\/cuts\/\d{1,9}$/.test(req.path) || /^\/api\/incidents\/\d{1,9}$/.test(req.path))
    if (req.method === 'GET' || req.method === 'HEAD' || isAuthPost || isAllowedDelete) return next()
    res.setHeader('Allow', 'GET, HEAD, POST (sesión), DELETE (cortes e incidencias)')
    fail(res, 405, 'Método no permitido')
  })

  app.get('/', (_req, res) => {
    res.type('html').send(PAGE_HTML)
  })
  app.get('/app.css', (_req, res) => {
    res.type('css').send(PAGE_CSS)
  })
  app.get('/app.js', (_req, res) => {
    res.type('js').send(PAGE_JS)
  })

  app.post('/api/login', express.json({ limit: '2kb' }), (req, res) => {
    const body = (req.body ?? {}) as { username?: unknown; password?: unknown }
    const username = typeof body.username === 'string' ? body.username.trim() : ''
    const password = typeof body.password === 'string' ? body.password : ''
    const ip = req.socket.remoteAddress ?? '?'
    const key = `${ip}|${username.toLowerCase()}`
    const wait = auth.lockedFor(key)
    if (wait > 0) {
      fail(res, 429, `Demasiados intentos. Espera ${Math.ceil(wait / 60)} min e inténtalo de nuevo.`)
      return
    }
    const user = users().find((u) => u.username.toLowerCase() === username.toLowerCase())
    const valid = password !== '' && password.length <= 200 && checkPassword(password, user?.password ?? null)
    if (!valid || !user) {
      auth.recordFailure(key)
      console.warn(`${LOG} acceso rechazado para "${username.slice(0, 40)}" desde ${ip}`)
      fail(res, 401, 'Usuario o contraseña incorrectos')
      return
    }
    auth.recordSuccess(key)
    const { token, maxAgeSeconds } = auth.create(user.username)
    console.log(`${LOG} acceso de "${user.username}" desde ${ip}`)
    res.setHeader('Set-Cookie', `${COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAgeSeconds}`)
    ok(res, { username: user.username })
  })

  app.post('/api/logout', (req, res) => {
    auth.destroy(cookieOf(req))
    res.setHeader('Set-Cookie', `${COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`)
    ok(res, { bye: true })
  })

  // Todo lo demás de /api exige sesión válida (y que el usuario siga existiendo en el archivo).
  app.use('/api', (req, res, next) => {
    const names = users().map((u) => u.username)
    const username = auth.verify(cookieOf(req), (n) => names.includes(n))
    if (!username) {
      fail(res, 401, 'Sesión vencida')
      return
    }
    res.locals['username'] = username
    next()
  })

  app.get('/api/me', (_req, res) => ok(res, { username: res.locals['username'] }))
  app.get('/api/shifts', (req, res) => ok(res, reader.shifts(intParam(req.query.limit) ?? 100)))
  app.delete('/api/cuts/:id', (req, res) => {
    const id = intParam(req.params.id)
    if (id === null || id < 1) {
      fail(res, 400, 'Identificador de corte inválido')
      return
    }
    writer.hideCut(id)
    console.log(`${LOG} corte #${id} ocultado por "${String(res.locals['username'])}"`)
    ok(res, { deleted: true })
  })

  const shiftId = (req: Request): number => {
    const id = intParam(req.query.shift_id)
    if (id === null) throw new PanelError(400, 'El turno es obligatorio')
    return id
  }
  app.get('/api/cash-cut', (req, res) => ok(res, reader.cashCut(shiftId(req))))
  app.get('/api/cash-cut.csv', (req, res) => {
    const id = shiftId(req)
    const c = reader.cashCut(id) as {
      shift: { cashier_name: string; opened_at: string; closed_at: string | null; opening_cash: number }
      sales: { orders: number; total: number }
      byMethod: Array<{ method: string; total: number }>
      notaSummary: Array<{ label: string; count: number; total: number }>
      supplierPayments: Array<{ supplier_name: string; method: string; concept: string; amount: number; created_at: string }>
      cashOut: number
      expectedCash: number
      declaredCash: number | null
      variance: number | null
    }
    csv(res, `corte-turno-${id}.csv`, [
      ['Corte de caja', `Turno #${id}`, c.shift.cashier_name],
      ['Abierto', c.shift.opened_at, 'Cerrado', c.shift.closed_at],
      [],
      ['Concepto', 'Monto'],
      ['Pedidos', c.sales.orders],
      ['Ventas del turno', c.sales.total],
      ['Fondo inicial', c.shift.opening_cash],
      ['Pagos a proveedores en efectivo', c.cashOut],
      ['Efectivo esperado', c.expectedCash],
      ['Efectivo declarado', c.declaredCash],
      ['Diferencia', c.variance],
      [],
      ['Ventas por método', 'Total'],
      ...c.byMethod.map((m): Cell[] => [method(m.method), m.total]),
      [],
      ['Notas del comedor', 'Pedidos', 'Total'],
      ...c.notaSummary.map((n): Cell[] => [n.label, n.count, n.total]),
      [],
      ['Pagos a proveedores', 'Método', 'Concepto', 'Monto', 'Fecha'],
      ...c.supplierPayments.map((p): Cell[] => [p.supplier_name, method(p.method), p.concept, p.amount, p.created_at])
    ])
  })

  const range = (req: Request): { from: string; to: string } => {
    const from = isISODate(req.query.from) ? req.query.from : todayLocalISO()
    const to = isISODate(req.query.to) ? req.query.to : from
    return { from, to }
  }
  app.get('/api/summary', (req, res) => {
    const { from, to } = range(req)
    ok(res, reader.summary(from, to))
  })
  app.get('/api/summary.csv', (req, res) => {
    const { from, to } = range(req)
    const s = reader.summary(from, to) as {
      totals: { orders: number; subtotal: number; iva: number; total: number }
      byDay: Array<{ day: string; orders: number; total: number }>
      byMethod: Array<{ method: string; orders: number; total: number }>
      byShift: Array<{ cashier_name: string; orders: number; total: number }>
      byProduct: Array<{ product_name: string; qty: number; total: number }>
      suppliers: { total: number; bySupplier: Array<{ name: string; payments: number; total: number }> }
    }
    csv(res, `ventas-${from}_a_${to}.csv`, [
      ['Reporte de ventas', from, to],
      ['Pedidos', 'Subtotal', 'IVA', 'Total'],
      [s.totals.orders, s.totals.subtotal, s.totals.iva, s.totals.total],
      [],
      ['Día', 'Pedidos', 'Total'],
      ...s.byDay.map((d): Cell[] => [d.day, d.orders, d.total]),
      [],
      ['Método de pago', 'Pedidos', 'Total'],
      ...s.byMethod.map((m): Cell[] => [method(m.method), m.orders, m.total]),
      [],
      ['Cajero', 'Pedidos', 'Total'],
      ...s.byShift.map((m): Cell[] => [m.cashier_name, m.orders, m.total]),
      [],
      ['Producto', 'Cantidad', 'Total'],
      ...s.byProduct.map((p): Cell[] => [p.product_name, p.qty, p.total]),
      [],
      ['Proveedor', 'Pagos', 'Total'],
      ...s.suppliers.bySupplier.map((p): Cell[] => [p.name, p.payments, p.total])
    ])
  })

  app.get('/api/incident-periods', (_req, res) => ok(res, reader.incidentPeriods()))
  app.delete('/api/incidents/:id', (req, res) => {
    const id = intParam(req.params.id)
    if (id === null || id < 1) {
      fail(res, 400, 'Identificador de incidencia inválido')
      return
    }
    writer.deleteIncident(id)
    console.log(`${LOG} incidencia #${id} eliminada por "${String(res.locals['username'])}"`)
    ok(res, { deleted: true })
  })
  const periodId = (req: Request): number => {
    const id = intParam(req.query.period_id)
    if (id === null) throw new PanelError(400, 'El periodo es obligatorio')
    return id
  }
  app.get('/api/incidents', (req, res) => ok(res, reader.incidents(periodId(req))))
  app.get('/api/incidents.csv', (req, res) => {
    const r = reader.incidents(periodId(req))
    const p = r.period as { start_date: string; end_date: string }
    csv(res, `incidencias-${p.start_date}_a_${p.end_date}.csv`, [
      ['Fecha', 'Empleado', 'Turno', 'Incidencia', 'Gastos médicos', 'Vacaciones', 'Comentarios'],
      ...r.incidents.map((i): Cell[] => [
        String(i['work_date']),
        String(i['employee_name']),
        String(i['work_shift']),
        String(i['incident']),
        Number(i['medical_expenses']),
        Boolean(i['vacation']),
        String(i['comments'])
      ])
    ])
  })

  app.use((_req, res) => fail(res, 404, 'No encontrado'))
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof PanelError) return fail(res, err.status, err.message)
    console.error(`${LOG} error`, err)
    fail(res, 500, 'Error interno del panel')
  })
  return app
}

/**
 * Arranca el panel si existe `panel-remoto.json` con al menos un usuario. NUNCA lanza ni toca el POS:
 * si algo falla, solo se registra y el punto de venta sigue como siempre.
 */
export function startRemotePanel(dataDir: string): RemotePanel | null {
  try {
    const cfg = readPanelConfig(dataDir)
    if (!cfg || cfg.users.length === 0) {
      console.log(`${LOG} desactivado (no hay usuarios; se crean con scripts/panel-usuario.cjs)`)
      return null
    }
    const reader = PanelReader.open(path.join(dataDir, 'fruty-pos.db'))
    const writer = PanelWriter.open(path.join(dataDir, 'fruty-pos.db'))
    const app = createApp(dataDir, reader, writer, cfg.session_hours)
    let server: Server | null = null
    let timer: NodeJS.Timeout | null = null
    let closed = false

    const listen = (host: string): void => {
      const s = app.listen(cfg.port, host, () => console.log(`${LOG} escuchando en http://${host}:${cfg.port}`))
      s.on('error', (err) => console.error(`${LOG} no se pudo abrir ${host}:${cfg.port}: ${err.message}`))
      server = s
    }
    const tryTailscale = (): boolean => {
      const ip = tailscaleAddress()
      if (!ip) return false
      listen(ip)
      return true
    }

    if (cfg.host !== 'auto') {
      listen(cfg.host)
    } else if (!tryTailscale()) {
      console.warn(`${LOG} no hay interfaz de Tailscale todavía; reintento cada 30 s (no se abre en la red del local)`)
      timer = setInterval(() => {
        if (!closed && tryTailscale() && timer) {
          clearInterval(timer)
          timer = null
        }
      }, 30_000)
      timer.unref()
    }

    return {
      close() {
        closed = true
        if (timer) clearInterval(timer)
        server?.close()
        reader.close()
        writer.close()
      }
    }
  } catch (err) {
    console.error(`${LOG} no arrancó:`, err instanceof Error ? err.message : err)
    return null
  }
}
