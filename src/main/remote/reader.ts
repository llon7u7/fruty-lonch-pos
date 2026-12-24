import { DatabaseSync } from 'node:sqlite'

type Param = string | number | null

// Mismas reglas que api.ts: el dinero cuenta aunque cocina/caja ya hayan movido el pedido; solo el cancelado queda fuera.
const PAID = `('pendiente', 'completado', 'entregado')`
const MAX_RANGE_DAYS = 366

export function isISODate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [y, m, d] = value.split('-').map(Number)
  const date = new Date(Date.UTC(y, m - 1, d))
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d
}

export function todayLocalISO(): string {
  const d = new Date()
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** `created_at` está en UTC y las fechas de la gente son locales: se compara contra el rango UTC del día local. */
function localDayStart(dateISO: string, dayOffset = 0): string {
  const [y, m, d] = dateISO.split('-').map(Number)
  return new Date(y || 1970, (m || 1) - 1, (d || 1) + dayOffset).toISOString()
}

function daysBetween(from: string, to: string): number {
  const [fy, fm, fd] = from.split('-').map(Number)
  const [ty, tm, td] = to.split('-').map(Number)
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86400000)
}

const round2 = (n: number): number => Math.round(n * 100) / 100
const num = (v: unknown): number => Number(v ?? 0)

export class PanelError extends Error {
  constructor(
    public status: number,
    message: string
  ) {
    super(message)
  }
}

/**
 * Lectura de `fruty-pos.db` con una conexión propia abierta en SOLO LECTURA: aunque hubiera un
 * error en este código, SQLite rechaza cualquier escritura ("attempt to write a readonly database").
 */
export class PanelReader {
  private constructor(private db: DatabaseSync) {}

  static open(dbPath: string): PanelReader {
    const db = new DatabaseSync(dbPath, { readOnly: true })
    db.exec('PRAGMA busy_timeout = 5000')
    db.exec('PRAGMA query_only = ON')
    return new PanelReader(db)
  }

  close(): void {
    try {
      this.db.close()
    } catch {
      /* ya cerrada */
    }
  }

  private all<T>(sql: string, ...params: Param[]): T[] {
    return this.db.prepare(sql).all(...params) as unknown as T[]
  }

  private get<T>(sql: string, ...params: Param[]): T | undefined {
    return this.db.prepare(sql).get(...params) as unknown as T | undefined
  }

  shifts(limit = 100): unknown[] {
    const n = Math.min(Math.max(Math.trunc(limit) || 100, 1), 500)
    return this.all(
      `SELECT s.id, s.opened_at, s.closed_at, s.cashier_name, s.opening_cash, s.closing_declared, s.status,
              (SELECT COUNT(*) FROM orders o WHERE o.shift_id = s.id AND o.status IN ${PAID}) AS orders,
              (SELECT COALESCE(SUM(o.total), 0) FROM orders o WHERE o.shift_id = s.id AND o.status IN ${PAID}) AS sales
         FROM shifts s WHERE s.cut_deleted_at IS NULL ORDER BY s.id DESC LIMIT ?`,
      n
    )
  }

  cashCut(shiftId: number): Record<string, unknown> {
    const shift = this.get<{
      id: number
      opened_at: string
      closed_at: string | null
      cashier_name: string
      opening_cash: number
      closing_declared: number | null
      status: string
      cut_snapshot: string | null
      cut_deleted_at: string | null
    }>(
      'SELECT id, opened_at, closed_at, cashier_name, opening_cash, closing_declared, status, cut_snapshot, cut_deleted_at FROM shifts WHERE id = ?',
      shiftId
    )
    if (!shift || shift.cut_deleted_at !== null) throw new PanelError(404, 'Corte no encontrado')
    if (shift.cut_snapshot !== null) {
      const snapshot: unknown = JSON.parse(shift.cut_snapshot)
      if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot) || !('shift' in snapshot) || !('byMethod' in snapshot)) {
        throw new PanelError(500, 'El corte guardado tiene un formato inválido')
      }
      return snapshot as Record<string, unknown>
    }
    const byMethod = this.all<{ method: string; total: number; usd_total: number; usd_change: number }>(
      `SELECT p.method, COALESCE(SUM(p.amount), 0) AS total, COALESCE(SUM(p.usd_amount), 0) AS usd_total,
              COALESCE(SUM(p.change_mxn), 0) AS usd_change
         FROM payments p JOIN orders o ON o.id = p.order_id
        WHERE o.shift_id = ? AND o.status IN ${PAID} GROUP BY p.method`,
      shiftId
    ).map((r) => ({ method: r.method, total: num(r.total), usd_total: num(r.usd_total), usd_change: num(r.usd_change) }))
    const sales = this.get<{ orders: number; total: number }>(
      `SELECT COUNT(*) AS orders, COALESCE(SUM(total), 0) AS total FROM orders WHERE shift_id = ? AND status IN ${PAID}`,
      shiftId
    )
    const supplierPayments = this.all<{ id: number; supplier_name: string; method: string; amount: number; concept: string; created_at: string }>(
      `SELECT sp.id, s.name AS supplier_name, sp.method, sp.amount, sp.concept, sp.created_at
         FROM supplier_payments sp JOIN suppliers s ON s.id = sp.supplier_id
        WHERE sp.shift_id = ? ORDER BY sp.id`,
      shiftId
    ).map((r) => ({ ...r, id: num(r.id), amount: num(r.amount) }))
    const notas = this.all<{ label: string; count: number; total: number }>(
      `SELECT COALESCE(NULLIF(MIN(TRIM(o.nota_label) COLLATE NOCASE), ''), 'Sin referencia') AS label,
              COUNT(DISTINCT o.id) AS count, COALESCE(SUM(p.amount), 0) AS total
         FROM payments p JOIN orders o ON o.id = p.order_id
        WHERE o.shift_id = ? AND o.status IN ${PAID} AND p.method = 'nota'
        GROUP BY lower(trim(o.nota_label)) ORDER BY label COLLATE NOCASE`,
      shiftId
    ).map((r) => ({ label: r.label, count: num(r.count), total: num(r.total) }))

    const totalOf = (method: string): number => byMethod.find((r) => r.method === method)?.total ?? 0
    const cashSales = totalOf('cash')
    const dollarSales = totalOf('dollar')
    const cashOut = supplierPayments.filter((r) => r.method === 'cash').reduce((sum, r) => sum + r.amount, 0)
    const expectedCash = round2(num(shift.opening_cash) + cashSales + dollarSales - cashOut)
    const declared = shift.closing_declared === null ? null : num(shift.closing_declared)
    return {
      shift,
      sales: { orders: num(sales?.orders), total: num(sales?.total) },
      byMethod,
      notaSummary: notas,
      supplierPayments,
      cashSales,
      dollarSales,
      cashOut,
      expectedCash,
      declaredCash: declared,
      variance: declared === null ? null : round2(declared - expectedCash)
    }
  }

  summary(from: string, to: string): Record<string, unknown> {
    if (!isISODate(from) || !isISODate(to)) throw new PanelError(400, 'Las fechas deben ser AAAA-MM-DD')
    const span = daysBetween(from, to)
    if (span < 0) throw new PanelError(400, 'La fecha inicial es posterior a la final')
    if (span >= MAX_RANGE_DAYS) throw new PanelError(400, `El rango máximo es de ${MAX_RANGE_DAYS} días`)
    const range: Param[] = [localDayStart(from), localDayStart(to, 1)]
    const paid = `o.status IN ${PAID} AND o.created_at >= ? AND o.created_at < ?`
    const totals = this.get<{ orders: number; subtotal: number; iva: number; total: number }>(
      `SELECT COUNT(*) AS orders, COALESCE(SUM(o.subtotal), 0) AS subtotal, COALESCE(SUM(o.iva), 0) AS iva,
              COALESCE(SUM(o.total), 0) AS total FROM orders o WHERE ${paid}`,
      ...range
    )
    const byDay = this.all<{ day: string; orders: number; total: number }>(
      `SELECT date(o.created_at, 'localtime') AS day, COUNT(*) AS orders, COALESCE(SUM(o.total), 0) AS total
         FROM orders o WHERE ${paid} GROUP BY day ORDER BY day`,
      ...range
    )
    const byMethod = this.all<{ method: string; total: number; orders: number }>(
      `SELECT p.method, COALESCE(SUM(p.amount), 0) AS total, COUNT(DISTINCT p.order_id) AS orders
         FROM payments p JOIN orders o ON o.id = p.order_id WHERE ${paid} GROUP BY p.method ORDER BY total DESC`,
      ...range
    )
    const byProduct = this.all<{ product_name: string; qty: number; total: number }>(
      `SELECT oi.product_name, SUM(oi.qty) AS qty, COALESCE(SUM(oi.subtotal), 0) AS total
         FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE ${paid} GROUP BY oi.product_name ORDER BY total DESC`,
      ...range
    )
    const byShift = this.all<{ cashier_name: string; orders: number; total: number }>(
      `SELECT COALESCE(s.cashier_name, 'Sin turno') AS cashier_name, COUNT(o.id) AS orders, COALESCE(SUM(o.total), 0) AS total
         FROM orders o LEFT JOIN shifts s ON s.id = o.shift_id WHERE ${paid} GROUP BY s.id ORDER BY total DESC`,
      ...range
    )
    const sRange: Param[] = [localDayStart(from), localDayStart(to, 1)]
    const supTotals = this.get<{ total: number; cash: number }>(
      `SELECT COALESCE(SUM(amount), 0) AS total, COALESCE(SUM(CASE WHEN method = 'cash' THEN amount ELSE 0 END), 0) AS cash
         FROM supplier_payments WHERE created_at >= ? AND created_at < ?`,
      ...sRange
    )
    const supBySupplier = this.all<{ name: string; payments: number; total: number }>(
      `SELECT s.name AS name, COUNT(sp.id) AS payments, COALESCE(SUM(sp.amount), 0) AS total
         FROM supplier_payments sp JOIN suppliers s ON s.id = sp.supplier_id
        WHERE sp.created_at >= ? AND sp.created_at < ? GROUP BY s.id ORDER BY total DESC`,
      ...sRange
    )
    const n = <T extends Record<string, unknown>>(rows: T[]): T[] =>
      rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'bigint' ? Number(v) : v])) as T)
    return {
      from,
      to,
      totals: { orders: num(totals?.orders), subtotal: num(totals?.subtotal), iva: num(totals?.iva), total: num(totals?.total) },
      byDay: n(byDay),
      byMethod: n(byMethod),
      byProduct: n(byProduct),
      byShift: n(byShift),
      suppliers: { total: num(supTotals?.total), cash: num(supTotals?.cash), bySupplier: n(supBySupplier) }
    }
  }

  /** Periodos de incidencias (semana de martes a lunes). No crea ninguno: el panel nunca escribe. */
  incidentPeriods(): unknown[] {
    const current = this.get<{ id: number }>(
      'SELECT id FROM employee_incident_periods WHERE archived_at IS NULL ORDER BY start_date DESC LIMIT 1'
    )
    return this.all<{ id: number; start_date: string; end_date: string; archived_at: string | null; count: number }>(
      `SELECT p.id, p.start_date, p.end_date, p.archived_at,
              (SELECT COUNT(*) FROM employee_incidents i
                WHERE i.period_id = p.id OR (i.period_id IS NULL AND i.work_date BETWEEN p.start_date AND p.end_date)) AS count
         FROM employee_incident_periods p ORDER BY p.start_date DESC LIMIT 60`
    ).map((p) => ({ ...p, id: num(p.id), count: num(p.count), is_current: current !== undefined && num(current.id) === num(p.id) }))
  }

  incidents(periodId: number): { period: Record<string, unknown>; incidents: Array<Record<string, unknown>>; totals: Record<string, number> } {
    const period = this.get<{ id: number; start_date: string; end_date: string; archived_at: string | null }>(
      'SELECT id, start_date, end_date, archived_at FROM employee_incident_periods WHERE id = ?',
      periodId
    )
    if (!period) throw new PanelError(404, 'Periodo no encontrado')
    const rows = this.all<{
      id: number
      work_date: string
      employee_name: string
      work_shift: string
      incident: string
      medical_expenses: number
      vacation: number
      comments: string
      created_at: string
    }>(
      `SELECT id, work_date, employee_name, work_shift, incident, medical_expenses, vacation, comments, created_at
         FROM employee_incidents
        WHERE period_id = ? OR (period_id IS NULL AND work_date BETWEEN ? AND ?)
        ORDER BY work_date DESC, id DESC`,
      period.id,
      period.start_date,
      period.end_date
    ).map((r) => ({ ...r, id: num(r.id), medical_expenses: num(r.medical_expenses), vacation: num(r.vacation) === 1 }))
    return {
      period: { ...period, id: num(period.id) },
      incidents: rows,
      totals: {
        count: rows.length,
        medical_expenses: round2(rows.reduce((s, r) => s + r.medical_expenses, 0)),
        vacation: rows.filter((r) => r.vacation).length
      }
    }
  }
}
