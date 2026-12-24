import { Router, type Request, type Response } from 'express'
import { randomBytes } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Db, type SqlValue } from './db'
import { completePinMatches, getSettings, setCompletePin, setSetting, type AppSettings } from './settings'
import { PrinterService, buildTicket, type ReceiptItem, type TicketPayment } from './printer'
import { MENU_THEME } from './menu-theme'
import type { WsHub } from './hub'
import { activarLicencia, estadoLicencia, esLlaveAdmin, fijarCajaPrincipal, ponerBloqueo } from './license'

export interface ServerDirs {
  dataDir: string
  staticDir: string
  /** Nombre de la caja que guarda los datos (caja 1). La licencia la usa para saber cuál sigue
   *  vendiendo cuando ya no alcanza para las dos. */
  caja?: string
}

// El dinero de un pedido cuenta aunque la cocina lo marque como completado o la caja lo marque
// como entregado: para el turno, el corte y los reportes lo único que se excluye es el cancelado.
const PAID_STATUSES = `('pendiente', 'completado', 'entregado')`

// Estados por los que un pedido sigue vivo: lo que espera en cocina o ya está listo para entregar.
const OPEN_STATUSES = `('pendiente', 'completado')`

const ORDER_STATUSES = ['pendiente', 'completado', 'entregado', 'cancelled'] as const

interface SupplierPaymentRow {
  id: number
  supplier_id: number
  supplier_name: string
  method: string
  amount: number
  concept: string
  created_at: string
}

interface NotaSummaryRow {
  label: string
  count: number
  total: number
}

function supplierPaymentsOfShift(db: Db, shiftId: number): SupplierPaymentRow[] {
  return db
    .all<{ id: number; supplier_id: number; supplier_name: string; method: string; amount: number; concept: string; created_at: string }>(
      `SELECT sp.id, sp.supplier_id, s.name AS supplier_name, sp.method, sp.amount, sp.concept, sp.created_at
       FROM supplier_payments sp
       JOIN suppliers s ON s.id = sp.supplier_id
       WHERE sp.shift_id = ?
       ORDER BY sp.id`,
      shiftId
    )
    .map((row) => ({
      id: Number(row.id),
      supplier_id: Number(row.supplier_id),
      supplier_name: row.supplier_name,
      method: row.method,
      amount: Number(row.amount),
      concept: row.concept,
      created_at: row.created_at
    }))
}

function notaSummaryOfShift(db: Db, shiftId: number): NotaSummaryRow[] {
  return db.all<NotaSummaryRow>(
    `SELECT COALESCE(NULLIF(MIN(TRIM(o.nota_label) COLLATE NOCASE), ''), 'Sin referencia') AS label,
            COUNT(DISTINCT o.id) AS count,
            COALESCE(SUM(p.amount), 0) AS total
       FROM payments p
       JOIN orders o ON o.id = p.order_id
      WHERE o.shift_id = ? AND o.status IN ${PAID_STATUSES} AND p.method = 'nota'
      GROUP BY lower(trim(o.nota_label))
      ORDER BY label COLLATE NOCASE`,
    shiftId
  ).map((row) => ({
    label: row.label,
    count: Number(row.count),
    total: Number(row.total)
  }))
}

interface CashCutSnapshot {
  shift: {
    id: number
    opened_at: string
    closed_at: string | null
    cashier_name: string
    opening_cash: number
    closing_declared: number | null
    status: string
  }
  sales: { orders: number; total: number }
  byMethod: Array<{ method: string; total: number; usd_total: number; usd_change: number }>
  notaSummary: NotaSummaryRow[]
  supplierPayments: SupplierPaymentRow[]
  cashSales: number
  dollarSales: number
  dollarUsd: number
  dollarChange: number
  cashOut: number
  expectedCash: number
  declaredCash: number | null
  variance: number | null
}

function cashCutOfShift(db: Db, shiftId: number): CashCutSnapshot | null {
  const shift = db.get<CashCutSnapshot['shift'] & { cut_snapshot: string | null }>(
    'SELECT id, opened_at, closed_at, cashier_name, opening_cash, closing_declared, status, cut_snapshot FROM shifts WHERE id = ?',
    shiftId
  )
  if (!shift) return null
  if (shift.cut_snapshot !== null) {
    const parsed: unknown = JSON.parse(shift.cut_snapshot)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || !('shift' in parsed) || !('byMethod' in parsed)) {
      throw new Error(`El corte guardado del turno ${shiftId} no tiene un formato válido`)
    }
    return parsed as CashCutSnapshot
  }
  const byMethod = db.all<CashCutSnapshot['byMethod'][number]>(
    `SELECT p.method, COALESCE(SUM(p.amount), 0) AS total, COALESCE(SUM(p.usd_amount), 0) AS usd_total,
            COALESCE(SUM(p.change_mxn), 0) AS usd_change
       FROM payments p JOIN orders o ON o.id = p.order_id
      WHERE o.shift_id = ? AND o.status IN ${PAID_STATUSES} GROUP BY p.method`,
    shiftId
  ).map((row) => ({
    method: row.method,
    total: Number(row.total),
    usd_total: Number(row.usd_total),
    usd_change: Number(row.usd_change)
  }))
  const sales = db.get<{ orders: number; total: number }>(
    `SELECT COUNT(*) AS orders, COALESCE(SUM(total), 0) AS total
       FROM orders WHERE shift_id = ? AND status IN ${PAID_STATUSES}`,
    shiftId
  )
  const supplierPayments = supplierPaymentsOfShift(db, shiftId)
  const notaSummary = notaSummaryOfShift(db, shiftId)
  const totalOf = (method: string): number => byMethod.find((row) => row.method === method)?.total ?? 0
  const cashSales = totalOf('cash')
  const dollarSales = totalOf('dollar')
  const dollarPayment = byMethod.find((row) => row.method === 'dollar')
  const dollarUsd = dollarPayment?.usd_total ?? 0
  const dollarChange = dollarPayment?.usd_change ?? 0
  const cashOut = supplierPayments.filter((row) => row.method === 'cash').reduce((sum, row) => sum + row.amount, 0)
  const expectedCash = round2(Number(shift.opening_cash) + cashSales + dollarSales - cashOut)
  const declaredCash = shift.closing_declared === null ? null : Number(shift.closing_declared)
  return {
    shift: {
      ...shift,
      id: Number(shift.id),
      opening_cash: Number(shift.opening_cash),
      closing_declared: declaredCash
    },
    sales: { orders: Number(sales?.orders ?? 0), total: Number(sales?.total ?? 0) },
    byMethod,
    notaSummary,
    supplierPayments,
    cashSales,
    dollarSales,
    dollarUsd,
    dollarChange,
    cashOut,
    expectedCash,
    declaredCash,
    variance: declaredCash === null ? null : round2(declaredCash - expectedCash)
  }
}

function ok(res: Response, data: unknown): void {
  res.json({ ok: true, data })
}

function fail(res: Response, status: number, error: string): void {
  res.status(status).json({ ok: false, error })
}

function asInt(value: unknown): number | null {
  const n = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(n) ? Math.trunc(n) : null
}

function asNumOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const n = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(n) ? n : null
}

const SESSION_TTL_MS = 8 * 60 * 60 * 1000

function clientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for']
  const raw = typeof fwd === 'string' ? fwd.split(',')[0].trim() : req.ip ?? req.socket?.remoteAddress
  return (raw?.replace('::ffff:', '') ?? '').trim() || 'local'
}

/**
 * ¿Este pedido tiene que pasar por la cocina? Solo lo que está en el menú del día (categorías con
 * `is_daily_menu = 1`) se cocina: papas, doritos, hielo o cualquier otra categoría permanente se
 * pagan y se entregan en el acto, así que no cuentan como "pedido" para la cocina. Las bebidas
 * tampoco, aunque su categoría sea del menú.
 */
function orderNeedsKitchen(db: Db, orderId: number): boolean {
  const row = db.get<{ n: number }>(
    `SELECT COUNT(*) AS n
       FROM order_items oi
       LEFT JOIN products p ON p.id = oi.product_id
       LEFT JOIN categories c ON c.id = p.category_id
      WHERE oi.order_id = ? AND c.is_daily_menu = 1 AND lower(c.name) <> 'bebidas'`,
    orderId
  )
  return Number(row?.n ?? 0) > 0
}

interface CategoryRow {
  id: number
  name: string
  sort: number
  is_daily_menu: number
}

interface ProductRow {
  id: number
  name: string
  base_price: number
  price_by_size: number
  price_option_group_id: number | null
  description: string
  image_path: string
  is_active: number
  sort: number
  category_name: string | null
}

interface ProductDbRow {
  id: number
  name: string
  category_id: number | null
  base_price: number
  price_by_size: number
  price_option_group_id: number | null
  description: string
  image_path: string
  is_active: number
  sort: number
}

interface OptionGroupRow {
  id: number
  name: string
  min_select: number
  max_select: number
  is_required: number
  is_price_by_size: number
  source_category_id: number | null
}

interface OptionItemRow {
  group_id: number
  id: number
  name: string
  price_delta: number
  sort: number
}

function listCategories(db: Db): CategoryRow[] {
  return db.all<CategoryRow>('SELECT id, name, sort, is_daily_menu FROM categories ORDER BY sort, id')
}

function listProducts(db: Db): ProductRow[] {
  return db.all<ProductRow>(
    `SELECT p.id, p.name, p.base_price, p.price_by_size, p.price_option_group_id,
            p.description, p.image_path, p.is_active, p.sort,
            c.name AS category_name
     FROM products p
     LEFT JOIN categories c ON c.id = p.category_id
     ORDER BY c.sort, p.sort`
  )
}

function optionGroupIdsFor(db: Db, productId: number): number[] {
  return db
    .all<{ option_group_id: number }>(
      'SELECT option_group_id FROM product_option_groups WHERE product_id = ? ORDER BY sort',
      productId
    )
    .map((r) => r.option_group_id)
}

function listOptionGroups(db: Db): Array<{
  id: number
  name: string
  min_select: number
  max_select: number
  is_required: boolean
  is_price_by_size: boolean
  source_category_id: number | null
  items: Array<{ id: number; name: string; price_delta: number; sort: number }>
}> {
  const groups = db.all<OptionGroupRow>(
    'SELECT id, name, min_select, max_select, is_required, is_price_by_size, source_category_id FROM option_groups ORDER BY id'
  )
  if (groups.length === 0) return []
  const ids = groups.map((g) => g.id)
  const items = db.all<OptionItemRow>(
    `SELECT group_id, id, name, price_delta, sort FROM option_group_items
     WHERE group_id IN (${ids.map(() => '?').join(',')}) ORDER BY sort`,
    ...ids
  )
  const byGroup = new Map<number, typeof items>()
  for (const item of items) {
    const list = byGroup.get(item.group_id) ?? []
    list.push(item)
    byGroup.set(item.group_id, list)
  }
  return groups.map((g) => ({
    ...g,
    is_required: g.is_required === 1,
    is_price_by_size: g.is_price_by_size === 1,
    items: byGroup.get(g.id) ?? []
  }))
}

interface DailyMenuRow {
  daily_id: number | null
  price_override: number | null
  base_price: number
  price_by_size: number
  price_option_group_id: number | null
  product_id: number
  category_id: number | null
  name: string
  description: string
  image_path: string
  sort: number
  category_name: string | null
  is_active: number
}

function buildDailyMenu(db: Db, date: string, includeInactive: boolean, includePermanent: boolean): Array<{
  daily_id: number | null
  product_id: number
  name: string
  description: string
  image_path: string
  category_name: string
  price: number
  price_by_size: boolean
  price_option_group_id: number | null
  price_override: number | null
  base_price: number
  sort: number
  is_active: boolean
  in_menu: boolean
  option_groups: Array<{
    id: number
    name: string
    min_select: number
    max_select: number
    is_required: boolean
    source_category_id: number | null
    items: Array<{ id: number; name: string; price_delta: number }>
  }>
}> {
  const activeFilter = includeInactive ? '' : 'AND p.is_active = 1'
  const permanentFilter = includePermanent ? '' : 'AND c.is_daily_menu = 1'
  const rows = db.all<DailyMenuRow>(
    `SELECT dm.id AS daily_id, dm.price_override, p.id AS product_id, p.category_id, p.name, p.description,
            p.image_path, p.sort, p.base_price, p.price_by_size, p.price_option_group_id,
            p.is_active, c.name AS category_name
    FROM products p
    LEFT JOIN daily_menu dm ON dm.product_id = p.id AND dm.sell_date = ?
     LEFT JOIN categories c ON c.id = p.category_id
    WHERE (dm.id IS NOT NULL OR c.is_daily_menu = 0) ${permanentFilter} ${activeFilter}
     ORDER BY c.sort, p.sort`,
    date
  )

  const included = new Map<number, DailyMenuRow>()
  for (const row of rows) included.set(row.product_id, row)

  const productIds = rows.map((r) => r.product_id)
  const groupsByProduct = new Map<number, ReturnType<typeof buildDailyMenu>[number]['option_groups']>()
  if (productIds.length > 0) {
    const inClause = productIds.map(() => '?').join(',')
    const groups = db.all<OptionGroupRow & { product_id: number }>(
      `SELECT pog.product_id, og.id, og.name, og.min_select, og.max_select, og.is_required,
              og.is_price_by_size, og.source_category_id
       FROM product_option_groups pog
       JOIN option_groups og ON og.id = pog.option_group_id
       WHERE pog.product_id IN (${inClause})
       ORDER BY pog.sort`,
      ...productIds
    )
    const groupIds = [...new Set(groups.map((g) => g.id))]
    const groupItems: OptionItemRow[] =
      groupIds.length > 0
        ? db.all<OptionItemRow>(
            `SELECT oi.group_id, oi.id, oi.name, oi.price_delta, oi.sort
             FROM option_group_items oi
             WHERE oi.group_id IN (${groupIds.map(() => '?').join(',')})
             ORDER BY oi.sort`,
            ...groupIds
          )
        : []
    const itemsByGroup = new Map<number, OptionItemRow[]>()
    for (const item of groupItems) {
      const list = itemsByGroup.get(item.group_id) ?? []
      list.push(item)
      itemsByGroup.set(item.group_id, list)
    }
    for (const g of groups) {
      const list = groupsByProduct.get(g.product_id) ?? []
      const items =
        g.source_category_id === null
          ? itemsByGroup.get(g.id) ?? []
          : rows.filter(
              (row) =>
                row.category_id === g.source_category_id &&
                row.daily_id !== null &&
                row.is_active === 1
            ).map((row) => ({
              id: row.product_id,
              name: row.name,
              price_delta: 0
            }))
      list.push({
        id: g.id,
        name: g.name,
        min_select: g.min_select,
        max_select: g.max_select,
        is_required: g.is_required === 1,
        source_category_id: g.source_category_id,
        items: items.map((i) => ({
          id: i.id,
          name: i.name,
          price_delta: i.price_delta
        }))
      })
      groupsByProduct.set(g.product_id, list)
    }
  }

  return rows.map((r) => ({
    daily_id: r.daily_id ?? null,
    product_id: r.product_id,
    name: r.name,
    description: r.description,
    image_path: r.image_path,
    category_name: r.category_name ?? 'General',
    price: r.price_by_size === 1 ? 0 : r.price_override ?? r.base_price,
    price_by_size: r.price_by_size === 1,
    price_option_group_id: r.price_option_group_id,
    price_override: r.price_override,
    base_price: r.base_price,
    sort: r.sort,
    is_active: r.is_active === 1,
    in_menu: true,
    option_groups: groupsByProduct.get(r.product_id) ?? []
  }))
}

function validateOptionGroupShape(body: unknown): { name: string; minSelect: number; maxSelect: number; isRequired: boolean; isPriceBySize: boolean; sourceCategoryId: number | null; items: Array<{ name: string; priceDelta: number }> } | null {
  if (!body || typeof body !== 'object') return null
  const b = body as Record<string, unknown>
  const name = typeof b.name === 'string' && b.name.trim() ? b.name.trim() : undefined
  const minSelect = asInt(b.min_select) ?? 1
  const maxSelect = asInt(b.max_select) ?? 1
  const isRequired = b.is_required === true || b.is_required === 1
  const isPriceBySize = b.is_price_by_size === true
  const sourceCategoryId =
    b.source_category_id === undefined || b.source_category_id === null || b.source_category_id === ''
      ? null
      : asInt(b.source_category_id)
  if (!name) return null
  if (minSelect < 0 || maxSelect < 1 || minSelect > maxSelect) return null
  if (b.source_category_id !== undefined && b.source_category_id !== null && b.source_category_id !== '' && sourceCategoryId === null) return null
  if (!Array.isArray(b.items)) return null
  const items: Array<{ name: string; priceDelta: number }> = []
  for (const raw of b.items) {
    if (!raw || typeof raw !== 'object') return null
    const item = raw as Record<string, unknown>
    if (typeof item.name !== 'string' || !item.name.trim()) return null
    items.push({ name: item.name.trim(), priceDelta: asNumOrNull(item.price_delta) ?? 0 })
  }
  if (
    isPriceBySize &&
    (minSelect !== 1 || maxSelect !== 1 || items.length === 0 || items.some((item) => item.priceDelta <= 0))
  ) {
    return null
  }
  if (
    sourceCategoryId !== null &&
    (minSelect !== 1 || maxSelect !== 1 || !isRequired || isPriceBySize || items.length !== 0)
  ) {
    return null
  }
  return { name, minSelect, maxSelect, isRequired, isPriceBySize, sourceCategoryId, items }
}

function todayLocalISO(): string {
  const d = new Date()
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/**
 * `created_at` se guarda en UTC, pero las fechas que manda la gente son locales (CDMX, UTC-6):
 * desde las 18:00 la fecha UTC ya es del día siguiente. Por eso los filtros por día comparan
 * contra el rango UTC que corresponde al día local, no contra `substr(created_at, 1, 10)`.
 */
function localDayStart(dateISO: string, dayOffset = 0): string {
  const [y, m, d] = dateISO.split('-').map(Number)
  return new Date(y || 1970, (m || 1) - 1, (d || 1) + dayOffset).toISOString()
}

interface EmployeeIncidentPeriod {
  id: number
  start_date: string
  end_date: string
}

interface EmployeeIncidentRow {
  id: number
  shift_id: number
  period_id: number | null
  work_date: string
  employee_name: string
  work_shift: string
  incident: string
  medical_expenses: number
  vacation: number
  comments: string
  created_at: string
}

function tuesdayStart(dateISO: string): string {
  const [year, month, day] = dateISO.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day))
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 5) % 7))
  return date.toISOString().slice(0, 10)
}

function addDaysToISO(dateISO: string, days: number): string {
  const [year, month, day] = dateISO.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day + days))
  return date.toISOString().slice(0, 10)
}

function activeEmployeeIncidentPeriod(db: Db): EmployeeIncidentPeriod {
  let period = db.get<EmployeeIncidentPeriod>(
    'SELECT id, start_date, end_date FROM employee_incident_periods WHERE archived_at IS NULL ORDER BY start_date DESC LIMIT 1'
  )
  if (!period) {
    const startDate = tuesdayStart(todayLocalISO())
    const endDate = addDaysToISO(startDate, 6)
    db.run(
      `INSERT INTO employee_incident_periods (start_date, end_date) VALUES (?, ?)
       ON CONFLICT(start_date) DO UPDATE SET end_date = excluded.end_date, archived_at = NULL`,
      startDate,
      endDate
    )
    period = db.get<EmployeeIncidentPeriod>(
      'SELECT id, start_date, end_date FROM employee_incident_periods WHERE start_date = ?',
      startDate
    )
  }
  if (!period) throw new Error('No se pudo preparar el periodo de incidencias')
  return { ...period, id: Number(period.id) }
}

function employeeIncidentsForPeriod(db: Db, period: EmployeeIncidentPeriod): EmployeeIncidentRow[] {
  return db.all<EmployeeIncidentRow>(
    `SELECT id, shift_id, period_id, work_date, employee_name, work_shift, incident, medical_expenses,
            vacation, comments, created_at
       FROM employee_incidents
      WHERE period_id = ? OR (period_id IS NULL AND work_date BETWEEN ? AND ?)
      ORDER BY work_date DESC, id DESC`,
    period.id,
    period.start_date,
    period.end_date
  ).map((row) => ({
    ...row,
    id: Number(row.id),
    shift_id: Number(row.shift_id),
    period_id: row.period_id === null ? null : Number(row.period_id),
    medical_expenses: Number(row.medical_expenses),
    vacation: Number(row.vacation)
  }))
}

function employeeIncidentStats(db: Db, period: EmployeeIncidentPeriod): { count: number; lastId: number } {
  const stats = db.get<{ count: number; last_id: number | null }>(
    `SELECT COUNT(*) AS count, MAX(id) AS last_id
       FROM employee_incidents
      WHERE period_id = ? OR (period_id IS NULL AND work_date BETWEEN ? AND ?)`,
    period.id,
    period.start_date,
    period.end_date
  )
  return { count: Number(stats?.count ?? 0), lastId: Number(stats?.last_id ?? 0) }
}

/**
 * Caja desde la que viene la llamada: cada equipo manda su nombre en `x-fruty-terminal` (lo tiene
 * en Ajustes). Si el nombre no existe en la base se ignora: es preferible un pedido sin cajón a
 * vender de más, y el corte se puede corregir después.
 */
function registerOf(db: Db, req: Request): { id: number; name: string } | null {
  const header = req.headers['x-fruty-terminal']
  const name = (Array.isArray(header) ? header[0] : header)?.trim() ?? ''
  if (name === '') return null
  const row = db.get<{ id: number; name: string }>('SELECT id, name FROM terminals WHERE name = ? AND is_active = 1', name)
  return row ? { id: Number(row.id), name: row.name } : null
}

function yaImpresoCount(db: Db, orderId: number): number {
  return Number(db.get<{ c: number }>('SELECT print_count AS c FROM orders WHERE id = ?', orderId)?.c ?? 0)
}

function round2(n: number): number {
  return Math.round(n * 100) / 100
}

interface OrderItemRow {
  id: number
  product_id: number | null
  product_name: string
  unit_price: number
  qty: number
  subtotal: number
  category_name: string | null
}

interface OrderOptionRow {
  order_item_id: number
  name: string
  price_delta: number
}

interface PaymentRow {
  method: string
  amount: number
  usd_amount: number | null
  change_mxn: number | null
}

interface PaymentInput {
  method: string
  amount: number
  usd_amount?: number
  change_mxn?: number
}

interface OrderLineInput {
  product_id: number
  qty: number
  options: Array<{ option_group_id: number; item_ids: number[] }>
}

function registerName(db: Db, registerId: number | null): string | null {
  if (registerId === null) return null
  const row = db.get<{ name: string }>('SELECT name FROM terminals WHERE id = ?', registerId)
  return row?.name ?? null
}

function orderSummary(db: Db, orderId: number): Record<string, unknown> {
  const order = db.get<{
    id: number
    order_number: number
    created_at: string
    paid_at: string | null
    completed_at: string | null
    completed_by: string | null
    delivered_at: string | null
    delivered_by: string | null
    register_id: number | null
    printed_at: string | null
    print_count: number
    status: string
    subtotal: number
    iva: number
    total: number
    notes: string
    nota_label: string
    received: number
    shift_id: number | null
  }>('SELECT * FROM orders WHERE id = ?', orderId)
  if (!order) return {}
  const items = db.all<OrderItemRow>(
    `SELECT oi.*, c.name AS category_name
     FROM order_items oi
     LEFT JOIN products p ON p.id = oi.product_id
     LEFT JOIN categories c ON c.id = p.category_id
     WHERE oi.order_id = ?
     ORDER BY oi.id`,
    orderId
  )
  const itemIds = items.map((i) => i.id)
  const options: OrderOptionRow[] =
    itemIds.length > 0
      ? db.all<OrderOptionRow>(
          `SELECT oio.order_item_id, oio.option_name AS name, oio.price_delta
           FROM order_item_options oio
           WHERE oio.order_item_id IN (${itemIds.map(() => '?').join(',')})
           ORDER BY oio.id`,
          ...itemIds
        )
      : []
  const payments = db.all<PaymentRow>('SELECT method, amount, usd_amount, change_mxn FROM payments WHERE order_id = ?', orderId)
  const cashPaid = payments.filter((payment) => payment.method === 'cash').reduce((sum, payment) => sum + payment.amount, 0)
  const changeGiven = round2(
    Math.max(order.received - cashPaid, 0) + payments.reduce((sum, payment) => sum + (payment.change_mxn ?? 0), 0)
  )
  const optionsByItem = new Map<number, Array<{ name: string; price_delta: number }>>()
  for (const o of options) {
    const list = optionsByItem.get(o.order_item_id) ?? []
    list.push({ name: o.name, price_delta: o.price_delta })
    optionsByItem.set(o.order_item_id, list)
  }
  return {
    id: order.id,
    order_number: order.order_number,
    status: order.status,
    kitchen: orderNeedsKitchen(db, orderId),
    created_at: order.created_at,
    paid_at: order.paid_at,
    completed_at: order.completed_at,
    completed_by: order.completed_by,
    delivered_at: order.delivered_at,
    delivered_by: order.delivered_by,
    subtotal: order.subtotal,
    iva: order.iva,
    total: order.total,
    notes: order.notes,
    nota_label: order.nota_label,
    received: order.received,
    change_given: changeGiven,
    shift_id: order.shift_id,
    register_id: order.register_id,
    register_name: registerName(db, order.register_id),
    printed_at: order.printed_at,
    print_count: order.print_count,
    items: items.map((i) => ({
      id: i.id,
      product_id: i.product_id,
      product_name: i.product_name,
      category_name: i.category_name ?? null,
      unit_price: i.unit_price,
      qty: i.qty,
      subtotal: i.subtotal,
      options: optionsByItem.get(i.id) ?? []
    })),
    payments
  }
}

export function createApiRouter(db: Db, dirs: ServerDirs, printer: PrinterService, hub: WsHub): Router {
  const router = Router()
  /**
   * Caja que está hablando. Si no manda `x-fruty-terminal` (un navegador suelto, p. ej. la
   * pantalla del menú) se toma la del servidor: es la que guarda los datos, o sea, la principal.
   */
  const cajaDe = (req: Request): string => {
    const header = req.headers['x-fruty-terminal']
    const nombre = Array.isArray(header) ? header[0] : header
    return (nombre ?? '').trim() === '' ? (dirs.caja ?? '') : String(nombre).trim()
  }
  const sessions = new Map<string, { expiresAt: number }>()
  const sessionFor = (req: Request): boolean => {
    const header = req.headers.authorization ?? ''
    const token = header.startsWith('Bearer ') ? header.slice(7) : ''
    if (!token) return false
    const session = sessions.get(token)
    if (!session) return false
    if (session.expiresAt < Date.now()) {
      sessions.delete(token)
      return false
    }
    return true
  }
  const requireSettingsSession = (req: Request, res: Response): boolean => {
    if (!getSettings(db).orders_complete_pin_set || sessionFor(req)) return true
    fail(res, 401, 'Ingresa el PIN de completado para modificar Ajustes')
    return false
  }
  const notifyMenuChanged = (): void => {
    hub.broadcast({ type: 'menu_changed', time: new Date().toISOString() })
  }

  /**
   * Estado de la suscripción. Lo consulta el POS para el aviso y el botón de cobrar; no trae nada
   * que sirva para fabricarse una licencia (la llave de administración solo vive en el hash).
   */
  /**
   * Lo que se corta cuando la licencia no alcanza es la VENTA (y el pago a proveedores, que también
   * es salida de dinero). Todo lo demás sigue: ver pedidos, imprimirlos, completarlos, entregarlos y
   * el corte de caja. Si el corte no se pudiera hacer, el turno se quedaría abierto y el dinero sin
   * cuadrar, que es justo lo que el dueño no puede dejar pasar.
   */
  const vendeEstaCaja = (req: Request, res: Response): boolean => {
    const estado = estadoLicencia(db, cajaDe(req))
    if (estado.estaCajaVende) return true
    fail(res, 402, estado.mensajeCajaSecundaria || estado.mensaje || 'El servicio está suspendido por falta de pago')
    return false
  }

  router.get('/license', (req, res) => {
    const caja = cajaDe(req)
    const estado = estadoLicencia(db, caja)
    fijarCajaPrincipal(db, caja)
    ok(res, estado)
  })

  /** Activar con el código que manda el dueño del sistema. */
  router.post('/license/activate', (req, res) => {
    if (!requireSettingsSession(req, res)) return
    const codigo = typeof (req.body as { codigo?: unknown })?.codigo === 'string' ? String((req.body as { codigo: string }).codigo) : ''
    const r = activarLicencia(db, codigo)
    if (!r.ok) {
      fail(res, 400, r.error)
      return
    }
    fijarCajaPrincipal(db, cajaDe(req))
    ok(res, estadoLicencia(db, cajaDe(req)))
  })

  /** Apagar o prender el bloqueo total. Solo con la llave de administración. */
  router.put('/license/lock', (req, res) => {
    if (!esLlaveAdmin(db, String(req.headers['x-fruty-admin'] ?? ''))) {
      fail(res, 403, 'Llave de administración incorrecta')
      return
    }
    const bloqueada = (req.body as { bloqueada?: unknown })?.bloqueada
    if (typeof bloqueada !== 'boolean') {
      fail(res, 400, 'Dile si se bloquea (true) o se desbloquea (false)')
      return
    }
    ponerBloqueo(db, bloqueada)
    ok(res, estadoLicencia(db, cajaDe(req)))
  })

  router.get('/health', (_req, res) => {
    const settings = getSettings(db)
    ok(res, {
      brand: settings.brand_name,
      version: 1,
      iva: settings.iva_rate,
      time: new Date().toISOString()
    })
  })

  router.get('/info', (req, res) => {
    const addresses = Object.values(os.networkInterfaces())
      .flatMap((items) => items ?? [])
      .filter((item) => item.family === 'IPv4' && !item.internal)
      .map((item) => item.address)
    const host = req.get('host') ?? ''
    const portPart = host.includes(':') ? host.slice(host.lastIndexOf(':') + 1) : ''
    const port = Number(portPart) || 4780
    ok(res, { port, addresses })
  })

  router.get('/settings', (_req, res) => {
    ok(res, getSettings(db))
  })

  router.put('/settings', (req, res) => {
    const body = req.body as Partial<AppSettings>
    if (!body || typeof body !== 'object') {
      fail(res, 400, 'Cuerpo inválido')
      return
    }
    const modifiesProtectedSetting = Object.keys(body).some((key) => key !== 'orders_sound_enabled')
    if (modifiesProtectedSetting && !requireSettingsSession(req, res)) return
    if (body.usd_exchange_rate !== undefined &&
      (typeof body.usd_exchange_rate !== 'number' || !Number.isFinite(body.usd_exchange_rate) || body.usd_exchange_rate <= 0)) {
      fail(res, 400, 'El tipo de cambio debe ser mayor que cero')
      return
    }
    for (const [key, value] of Object.entries(body)) {
      if (key === 'orders_complete_pin') {
        setCompletePin(db, value)
        continue
      }
      if (key === 'usd_exchange_rate') {
        setSetting(db, key, round2(value as number))
        continue
      }
      if (value !== undefined) setSetting(db, key, value)
    }
    const updated = getSettings(db)
    printer.updateConfig(updated.printer)
    ok(res, updated)
    notifyMenuChanged()
  })

  router.get('/categories', (_req, res) => {
    ok(res, listCategories(db))
  })

  router.post('/categories', (req, res) => {
    const body = req.body as { name?: unknown; sort?: unknown; is_daily_menu?: unknown }
    const name = typeof body?.name === 'string' && body.name.trim() ? body.name.trim() : null
    if (!name) {
      fail(res, 400, 'El nombre de la categoría es obligatorio')
      return
    }
    const maxSort = asInt(body?.sort) ?? null
    const sort = maxSort ?? (db.get<{ m: number }>('SELECT COALESCE(MAX(sort), 0) AS m FROM categories')?.m ?? 0) + 1
    const isDailyMenu = body.is_daily_menu === false ? 0 : 1
    const r = db.run('INSERT INTO categories (name, sort, is_daily_menu) VALUES (?, ?, ?)', name, sort, isDailyMenu)
    db.run(
      'INSERT INTO activity_log (created_at, type, message) VALUES (?, ?, ?)',
      new Date().toISOString(),
      'catalogo',
      `Categoría creada: ${name}`
    )
    ok(res, { id: Number(r.lastInsertRowid) })
    notifyMenuChanged()
  })

  router.put('/categories/reorder', (req, res) => {
    const body = req.body as { ids?: unknown }
    if (!Array.isArray(body?.ids)) {
      fail(res, 400, 'Se esperaba una lista de ids')
      return
    }
    const ids: unknown[] = body.ids
    db.withTransaction(() => {
      ids.forEach((raw, index) => {
        const id = asInt(raw)
        if (id !== null) db.run('UPDATE categories SET sort = ? WHERE id = ?', index, id)
      })
    })
    ok(res, listCategories(db))
    notifyMenuChanged()
  })

  router.put('/categories/:id', (req, res) => {
    const id = asInt(req.params.id)
    if (id === null) {
      fail(res, 400, 'Identificador inválido')
      return
    }
    const body = req.body as { name?: unknown; sort?: unknown; is_daily_menu?: unknown }
    const existing = db.get<CategoryRow>('SELECT * FROM categories WHERE id = ?', id)
    if (!existing) {
      fail(res, 404, 'Categoría no encontrada')
      return
    }
    const name = typeof body?.name === 'string' && body.name.trim() ? body.name.trim() : existing.name
    const sort = asInt(body?.sort) ?? existing.sort
    const isDailyMenu = body.is_daily_menu === undefined ? existing.is_daily_menu : body.is_daily_menu === false ? 0 : 1
    db.run('UPDATE categories SET name = ?, sort = ?, is_daily_menu = ? WHERE id = ?', name, sort, isDailyMenu, id)
    ok(res, { id })
    notifyMenuChanged()
  })

  router.delete('/categories/:id', (req, res) => {
    const id = asInt(req.params.id)
    if (id === null) {
      fail(res, 400, 'Identificador inválido')
      return
    }
    const used = db.get<{ c: number }>('SELECT COUNT(*) AS c FROM products WHERE category_id = ?', id)
    if ((used?.c ?? 0) > 0) {
      fail(res, 409, 'La categoría tiene platillos. Mueve o desactiva sus platillos primero.')
      return
    }
    const name = db.get<{ name: string }>('SELECT name FROM categories WHERE id = ?', id)?.name
    db.run('DELETE FROM categories WHERE id = ?', id)
    db.run(
      'INSERT INTO activity_log (created_at, type, message) VALUES (?, ?, ?)',
      new Date().toISOString(),
      'catalogo',
      `Categoría eliminada: ${name ?? id}`
    )
    ok(res, { id })
    notifyMenuChanged()
  })

  router.get('/products', (_req, res) => {
    ok(
      res,
      listProducts(db).map((p) => ({
        ...p,
        price_by_size: p.price_by_size === 1,
        option_group_ids: optionGroupIdsFor(db, p.id)
      }))
    )
  })

  const validSizePriceGroup = (groupIds: number[], sizeGroupId: number | null): boolean => {
    if (sizeGroupId === null || !groupIds.includes(sizeGroupId)) return false
    const sizeGroup = db.get<{ id: number; min_select: number; max_select: number; is_price_by_size: number }>(
      'SELECT id, min_select, max_select, is_price_by_size FROM option_groups WHERE id = ?',
      sizeGroupId
    )
    if (
      !sizeGroup ||
      sizeGroup.is_price_by_size !== 1 ||
      sizeGroup.min_select !== 1 ||
      sizeGroup.max_select !== 1
    ) return false
    const items = db.all<{ price_delta: number }>(
      'SELECT price_delta FROM option_group_items WHERE group_id = ?',
      sizeGroup.id
    )
    return items.length > 0 && items.every((item) => item.price_delta > 0)
  }

  router.post('/products', (req, res) => {
    const body = req.body as {
      name?: unknown
      category_id?: unknown
      base_price?: unknown
      price_by_size?: unknown
      price_option_group_id?: unknown
      description?: unknown
      image_path?: unknown
      is_active?: unknown
      option_group_ids?: unknown
    }
    const name = typeof body?.name === 'string' && body.name.trim() ? body.name.trim() : null
    if (body?.price_by_size !== undefined && typeof body.price_by_size !== 'boolean') {
      fail(res, 400, 'La opción de precio por tamaño es inválida')
      return
    }
    const priceBySize = body?.price_by_size === true
    const priceOptionGroupId = asInt(body?.price_option_group_id)
    const basePrice = priceBySize ? 0 : asNumOrNull(body?.base_price)
    if (!name) {
      fail(res, 400, 'El nombre del platillo es obligatorio')
      return
    }
    if (basePrice === null || basePrice < 0) {
      fail(res, 400, 'El precio base es obligatorio y no puede ser negativo')
      return
    }
    const categoryId = asInt(body?.category_id)
    const description = typeof body?.description === 'string' ? body.description : ''
    const imagePath = typeof body?.image_path === 'string' ? body.image_path : ''
    const isActive = body?.is_active === false ? 0 : 1
    const groupIds = Array.isArray(body?.option_group_ids)
      ? body.option_group_ids.map((x) => asInt(x)).filter((x): x is number => x !== null)
      : []
    if (priceBySize && !validSizePriceGroup(groupIds, priceOptionGroupId)) {
      fail(res, 400, 'Marca el grupo como precio por tamaño y asigna un precio mayor que cero a cada tamaño')
      return
    }

    const id = db.withTransaction(() => {
      const maxSort = db.get<{ m: number }>('SELECT COALESCE(MAX(sort), 0) AS m FROM products')?.m ?? 0
      const r = db.run(
        'INSERT INTO products (name, category_id, base_price, price_by_size, price_option_group_id, description, image_path, is_active, sort) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        name,
        categoryId,
        basePrice,
        priceBySize ? 1 : 0,
        priceBySize ? priceOptionGroupId : null,
        description,
        imagePath,
        isActive,
        maxSort + 1
      )
      const productId = Number(r.lastInsertRowid)
      groupIds.forEach((groupId, i) => {
        db.run(
          'INSERT INTO product_option_groups (product_id, option_group_id, sort) VALUES (?, ?, ?)',
          productId,
          groupId,
          i
        )
      })
      return productId
    })
    db.run(
      'INSERT INTO activity_log (created_at, type, message) VALUES (?, ?, ?)',
      new Date().toISOString(),
      'catalogo',
      `Platillo creado: ${name}`
    )
    ok(res, { id })
    notifyMenuChanged()
  })

  router.put('/products/:id', (req, res) => {
    const id = asInt(req.params.id)
    if (id === null) {
      fail(res, 400, 'Identificador inválido')
      return
    }
    const existing = db.get<ProductDbRow>('SELECT * FROM products WHERE id = ?', id)
    if (!existing) {
      fail(res, 404, 'Platillo no encontrado')
      return
    }
    const body = req.body as {
      name?: unknown
      category_id?: unknown
      base_price?: unknown
      price_by_size?: unknown
      price_option_group_id?: unknown
      description?: unknown
      image_path?: unknown
      is_active?: unknown
      option_group_ids?: unknown
    }
    if (body?.price_by_size !== undefined && typeof body.price_by_size !== 'boolean') {
      fail(res, 400, 'La opción de precio por tamaño es inválida')
      return
    }
    const priceBySize = body?.price_by_size === undefined
      ? existing.price_by_size === 1
      : body.price_by_size
    const priceOptionGroupId = priceBySize
      ? body?.price_option_group_id === undefined
        ? existing.price_option_group_id
        : asInt(body.price_option_group_id)
      : null
    const name = typeof body?.name === 'string' && body.name.trim() ? body.name.trim() : existing.name
    const basePrice = priceBySize ? 0 : asNumOrNull(body?.base_price) ?? existing.base_price
    const categoryId = body?.category_id === undefined || body?.category_id === null
      ? existing.category_id
      : asInt(body.category_id)
    const description = typeof body?.description === 'string' ? body.description : existing.description
    const imagePath =
      typeof body?.image_path === 'string' ? body.image_path : existing.image_path
    const isActive = body?.is_active === undefined ? existing.is_active : body.is_active === false ? 0 : 1
    const hasGroups = Array.isArray(body?.option_group_ids)
    const groupIds = hasGroups
      ? (body.option_group_ids as unknown[]).map((x) => asInt(x)).filter((x): x is number => x !== null)
      : optionGroupIdsFor(db, id)
    if (priceBySize && !validSizePriceGroup(groupIds, priceOptionGroupId)) {
      fail(res, 400, 'Marca el grupo como precio por tamaño y asigna un precio mayor que cero a cada tamaño')
      return
    }

    db.withTransaction(() => {
      db.run(
        'UPDATE products SET name = ?, category_id = ?, base_price = ?, price_by_size = ?, price_option_group_id = ?, description = ?, image_path = ?, is_active = ? WHERE id = ?',
        name,
        categoryId,
        basePrice,
        priceBySize ? 1 : 0,
        priceOptionGroupId,
        description,
        imagePath,
        isActive,
        id
      )
      if (hasGroups) {
        db.run('DELETE FROM product_option_groups WHERE product_id = ?', id)
        groupIds.forEach((groupId, i) => {
          db.run(
            'INSERT INTO product_option_groups (product_id, option_group_id, sort) VALUES (?, ?, ?)',
            id,
            groupId,
            i
          )
        })
      }
      if (priceBySize) {
        db.run('UPDATE daily_menu SET price_override = NULL WHERE product_id = ?', id)
      }
    })
    ok(res, { id })
    notifyMenuChanged()
  })

  router.post('/products/:id/photo', (req, res) => {
    const id = asInt(req.params.id)
    if (id === null) {
      fail(res, 400, 'Identificador inválido')
      return
    }
    const existing = db.get<ProductDbRow>('SELECT * FROM products WHERE id = ?', id)
    if (!existing) {
      fail(res, 404, 'Platillo no encontrado')
      return
    }
    const data = (req.body as { data?: unknown })?.data
    if (typeof data !== 'string' || !data) {
      fail(res, 400, 'Se esperaba el campo data (base64 o data-url de la imagen)')
      return
    }
    const match = /^data:([a-zA-Z\/0-9+\-.]+);base64,(.+)$/s.exec(data)
    const base64 = match ? match[2] : data
    const mime = match ? match[1] : (base64.startsWith('/9j/') ? 'image/jpeg' : base64.startsWith('iVBORw0KGgo') ? 'image/png' : base64.startsWith('UklGR') ? 'image/webp' : '')
    const extByMime: Record<string, string> = {
      'image/png': 'png',
      'image/jpeg': 'jpg',
      'image/webp': 'webp'
    }
    const ext = extByMime[mime]
    if (!ext) {
      fail(res, 400, 'Formato no soportado (usa PNG, JPG o WebP)')
      return
    }
    let raw: Buffer
    try {
      raw = Buffer.from(base64, 'base64')
    } catch {
      fail(res, 400, 'Imagen inválida')
      return
    }
    if (raw.length === 0 || raw.length > 4 * 1024 * 1024) {
      fail(res, 400, 'La imagen debe pesar hasta 4 MB')
      return
    }
    const dir = path.join(dirs.dataDir, 'uploads', 'products')
    fs.mkdirSync(dir, { recursive: true })
    const filePath = path.join(dir, `${id}.${ext}`)
    fs.writeFileSync(filePath, raw)
    const newImage = `/files/products/${id}.${ext}`
    if (existing.image_path && existing.image_path.startsWith('/files/') && existing.image_path !== newImage) {
      try {
        fs.unlinkSync(path.join(dir, path.posix.basename(decodeURIComponent(existing.image_path))))
      } catch {
        // foto antigua ya no existe
      }
    }
    db.run('UPDATE products SET image_path = ? WHERE id = ?', newImage, id)
    ok(res, { id, image_path: newImage })
    notifyMenuChanged()
  })

  router.delete('/products/:id', (req, res) => {
    const id = asInt(req.params.id)
    if (id === null) {
      fail(res, 400, 'Identificador inválido')
      return
    }
    const existing = db.get<ProductDbRow>('SELECT * FROM products WHERE id = ?', id)
    if (!existing) {
      fail(res, 404, 'Platillo no encontrado')
      return
    }

    if (existing.image_path && existing.image_path.startsWith('/files/')) {
      const relative = existing.image_path.replace(/^\//, '')
      const filePath = path.join(dirs.dataDir, relative.replace(/^files\//, ''))
      try {
        fs.unlinkSync(filePath)
      } catch {
        // ignora si la imagen ya no existe
      }
    }

    db.withTransaction(() => {
      db.run('DELETE FROM products WHERE id = ?', id)
      db.run(
        'INSERT INTO activity_log (created_at, type, message) VALUES (?, ?, ?)',
        new Date().toISOString(),
        'catalogo',
        `Platillo eliminado: ${existing.name}`
      )
    })
    ok(res, { id })
    notifyMenuChanged()
  })

  router.get('/option-groups', (_req, res) => {
    ok(res, listOptionGroups(db))
  })

  router.post('/option-groups', (req, res) => {
    const shape = validateOptionGroupShape(req.body)
    if (!shape) {
      fail(res, 400, 'Revisa el grupo: nombre obligatorio y rango de selección válido (mín ≤ máx)')
      return
    }
    if (
      shape.sourceCategoryId !== null &&
      db.get<{ is_daily_menu: number }>(
        'SELECT is_daily_menu FROM categories WHERE id = ?',
        shape.sourceCategoryId
      )?.is_daily_menu !== 1
    ) {
      fail(res, 400, 'Selecciona una categoría activa del menú del día para las opciones dinámicas')
      return
    }
    const id = db.withTransaction(() => {
      const r = db.run(
        'INSERT INTO option_groups (name, min_select, max_select, is_required, is_price_by_size, source_category_id) VALUES (?, ?, ?, ?, ?, ?)',
        shape.name,
        shape.minSelect,
        shape.maxSelect,
        shape.isRequired ? 1 : 0,
        shape.isPriceBySize ? 1 : 0,
        shape.sourceCategoryId
      )
      const groupId = Number(r.lastInsertRowid)
      shape.items.forEach((item, index) => {
        db.run(
          'INSERT INTO option_group_items (group_id, name, price_delta, sort) VALUES (?, ?, ?, ?)',
          groupId,
          item.name,
          item.priceDelta,
          index
        )
      })
      return groupId
    })
    ok(res, { id })
    notifyMenuChanged()
  })

  router.put('/option-groups/:id', (req, res) => {
    const id = asInt(req.params.id)
    if (id === null) {
      fail(res, 400, 'Identificador inválido')
      return
    }
    const existing = db.get<OptionGroupRow>('SELECT * FROM option_groups WHERE id = ?', id)
    if (!existing) {
      fail(res, 404, 'Grupo de opciones no encontrado')
      return
    }
    const shape = validateOptionGroupShape(req.body)
    if (!shape) {
      fail(res, 400, 'Revisa el grupo: nombre obligatorio y rango de selección válido (mín ≤ máx)')
      return
    }
    if (
      shape.sourceCategoryId !== null &&
      db.get<{ is_daily_menu: number }>(
        'SELECT is_daily_menu FROM categories WHERE id = ?',
        shape.sourceCategoryId
      )?.is_daily_menu !== 1
    ) {
      fail(res, 400, 'Selecciona una categoría activa del menú del día para las opciones dinámicas')
      return
    }
    const requiredBySizePricedProducts = db.get<{ count: number }>(
      `SELECT COUNT(*) AS count
       FROM product_option_groups pog
       JOIN products p ON p.id = pog.product_id
       WHERE pog.option_group_id = ? AND p.price_by_size = 1
         AND p.price_option_group_id = ?`,
      id,
      id
    )?.count ?? 0
    if (
      requiredBySizePricedProducts > 0 &&
      (
        !shape.isPriceBySize ||
        shape.minSelect !== 1 ||
        shape.maxSelect !== 1 ||
        shape.items.some((item) => item.priceDelta <= 0)
      )
    ) {
      fail(res, 409, 'Este grupo define el precio por tamaño de un platillo; conserva marcada esta función y mantén una opción con precio mayor que cero')
      return
    }
    db.withTransaction(() => {
      db.run(
        'UPDATE option_groups SET name = ?, min_select = ?, max_select = ?, is_required = ?, is_price_by_size = ?, source_category_id = ? WHERE id = ?',
        shape.name,
        shape.minSelect,
        shape.maxSelect,
        shape.isRequired ? 1 : 0,
        shape.isPriceBySize ? 1 : 0,
        shape.sourceCategoryId,
        id
      )
      db.run('DELETE FROM option_group_items WHERE group_id = ?', id)
      shape.items.forEach((item, index) => {
        db.run(
          'INSERT INTO option_group_items (group_id, name, price_delta, sort) VALUES (?, ?, ?, ?)',
          id,
          item.name,
          item.priceDelta,
          index
        )
      })
    })
    ok(res, { id })
    notifyMenuChanged()
  })

  router.delete('/option-groups/:id', (req, res) => {
    const id = asInt(req.params.id)
    if (id === null) {
      fail(res, 400, 'Identificador inválido')
      return
    }
    const existing = db.get<OptionGroupRow>('SELECT * FROM option_groups WHERE id = ?', id)
    if (!existing) {
      fail(res, 404, 'Grupo de opciones no encontrado')
      return
    }
    const usedForSizePricing = db.get<{ count: number }>(
      `SELECT COUNT(*) AS count
       FROM product_option_groups pog
       JOIN products p ON p.id = pog.product_id
       WHERE pog.option_group_id = ? AND p.price_by_size = 1
         AND p.price_option_group_id = ?`,
      id,
      id
    )?.count ?? 0
    if (usedForSizePricing > 0) {
      fail(res, 409, 'No se puede eliminar: este grupo define el precio por tamaño de uno o más platillos')
      return
    }
    db.run('DELETE FROM option_groups WHERE id = ?', id)
    ok(res, { id })
    notifyMenuChanged()
  })

  router.get('/daily-menu', (req, res) => {
    const date = typeof req.query.date === 'string' ? req.query.date : todayLocalISO()
    const includeInactive = req.query.all === '1'
    ok(res, buildDailyMenu(db, date, includeInactive, req.query.include_permanent === '1'))
  })

  router.post('/daily-menu/upsert', (req, res) => {
    const body = req.body as { date?: unknown; product_id?: unknown; price_override?: unknown }
    const date = typeof body?.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.date) ? body.date : null
    const productId = asInt(body?.product_id)
    if (!date || productId === null) {
      fail(res, 400, 'Fecha y producto son obligatorios')
      return
    }
    const product = db.get<{ id: number; price_by_size: number }>(
      'SELECT id, price_by_size FROM products WHERE id = ?',
      productId
    )
    if (!product) {
      fail(res, 404, 'Platillo no encontrado')
      return
    }
    const priceOverride = asNumOrNull(body?.price_override)
    if (product.price_by_size === 1 && priceOverride !== null) {
      fail(res, 400, 'Este platillo se cobra según el tamaño; no admite precio del día')
      return
    }
    db.run(
      `INSERT INTO daily_menu (product_id, sell_date, price_override) VALUES (?, ?, ?)
       ON CONFLICT(product_id, sell_date) DO UPDATE SET price_override = excluded.price_override`,
      productId,
      date,
      priceOverride
    )
    ok(res, { date, product_id: productId, price_override: priceOverride })
    notifyMenuChanged()
  })

  router.post('/daily-menu/remove', (req, res) => {
    const body = req.body as { date?: unknown; product_id?: unknown }
    const date = typeof body?.date === 'string' ? body.date : null
    const productId = asInt(body?.product_id)
    if (!date || productId === null) {
      fail(res, 400, 'Fecha y producto son obligatorios')
      return
    }
    db.run('DELETE FROM daily_menu WHERE sell_date = ? AND product_id = ?', date, productId)
    ok(res, { removed: true })
    notifyMenuChanged()
  })

  router.post('/daily-menu/copy', (req, res) => {
    const body = req.body as { from_date?: unknown; to_date?: unknown }
    const fromDate = typeof body?.from_date === 'string' ? body.from_date : null
    const toDate = typeof body?.to_date === 'string' ? body.to_date : null
    if (!fromDate || !toDate) {
      fail(res, 400, 'Se necesitan las fechas de origen y destino')
      return
    }
    const source = db.all<{ product_id: number; price_override: number | null }>(
      'SELECT product_id, price_override FROM daily_menu WHERE sell_date = ?',
      fromDate
    )
    db.withTransaction(() => {
      db.run('DELETE FROM daily_menu WHERE sell_date = ?', toDate)
      for (const row of source) {
        db.run(
          'INSERT INTO daily_menu (product_id, sell_date, price_override) VALUES (?, ?, ?)',
          row.product_id,
          toDate,
          row.price_override
        )
      }
    })
    db.run(
      'INSERT INTO activity_log (created_at, type, message) VALUES (?, ?, ?)',
      new Date().toISOString(),
      'menu',
      `Menú del ${fromDate} copiado a ${toDate} (${source.length} platillos)`
    )
    ok(res, { copied: source.length })
    notifyMenuChanged()
  })

  router.post('/daily-menu/fill', (req, res) => {
    const body = req.body as { date?: unknown }
    const date = typeof body?.date === 'string' ? body.date : null
    if (!date) {
      fail(res, 400, 'La fecha es obligatoria')
      return
    }
    const active = db.all<{ id: number }>('SELECT id FROM products WHERE is_active = 1 ORDER BY sort, id')
    let added = 0
    for (const product of active) {
      const exists = db.get<{ c: number }>(
        'SELECT COUNT(*) AS c FROM daily_menu WHERE sell_date = ? AND product_id = ?',
        date,
        product.id
      )
      if ((exists?.c ?? 0) === 0) {
        db.run(
          'INSERT INTO daily_menu (product_id, sell_date, price_override) VALUES (?, ?, NULL)',
          product.id,
          date
        )
        added += 1
      }
    }
    ok(res, { added })
    notifyMenuChanged()
  })

  router.post('/daily-menu/clear', (req, res) => {
    const body = req.body as { date?: unknown }
    const date = typeof body?.date === 'string' ? body.date : null
    if (!date) {
      fail(res, 400, 'La fecha es obligatoria')
      return
    }
    db.run('DELETE FROM daily_menu WHERE sell_date = ?', date)
    ok(res, { cleared: true })
    notifyMenuChanged()
  })

  router.get('/theme', (_req, res) => {
    const settings = getSettings(db)
    ok(res, {
      theme: MENU_THEME,
      brand: { name: settings.brand_name, slogan: settings.slogan }
    })
  })

  router.get('/orders', (req, res) => {
    const date = typeof req.query.date === 'string' ? req.query.date : null
    const status = typeof req.query.status === 'string' ? req.query.status : null
    const where: string[] = []
    const params: SqlValue[] = []
    if (date) {
      where.push('created_at >= ? AND created_at < ?')
      params.push(localDayStart(date), localDayStart(date, 1))
    }
    if (status) {
      // 'activos' = lo que sigue en cocina o ya está listo para entregar (pendiente + completado).
      const requested = status === 'activos' ? OPEN_STATUSES.replace(/[()']/g, '') : status
      const wanted = requested
        .split(',')
        .map((value) => value.trim())
        .filter((value): value is (typeof ORDER_STATUSES)[number] =>
          (ORDER_STATUSES as readonly string[]).includes(value)
        )
      if (wanted.length > 0) {
        where.push(`status IN (${wanted.map(() => '?').join(',')})`)
        params.push(...wanted)
      }
    }
    const rows = db.all<{ id: number }>(
      `SELECT id FROM orders ${where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''}
       ORDER BY id DESC LIMIT 200`,
      ...params
    )
    ok(res, rows.map((r) => orderSummary(db, r.id)))
  })

  router.get('/terminals', (_req, res) => {
    ok(
      res,
      db.all<{ id: number; name: string; is_active: number; created_at: string }>(
        'SELECT id, name, is_active, created_at FROM terminals ORDER BY id'
      ).map((t) => ({ id: Number(t.id), name: t.name, is_active: Number(t.is_active) === 1, created_at: t.created_at }))
    )
  })

  router.post('/terminals', (req, res) => {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : ''
    if (name === '') {
      fail(res, 400, 'Escribe el nombre de la caja')
      return
    }
    if (name !== cajaDe(req) && !requireSettingsSession(req, res)) return
    if (db.get('SELECT id FROM terminals WHERE name = ?', name)) {
      fail(res, 409, 'Ya existe una caja con ese nombre')
      return
    }
    const r = db.run('INSERT INTO terminals (name, created_at) VALUES (?, ?)', name, new Date().toISOString())
    ok(res, { id: Number(r.lastInsertRowid), name, is_active: true })
  })

  router.put('/terminals/:id', (req, res) => {
    if (!requireSettingsSession(req, res)) return
    const id = asInt(req.params.id)
    const terminal = id === null ? null : db.get<{ id: number; name: string }>('SELECT id, name FROM terminals WHERE id = ?', id)
    if (!terminal) {
      fail(res, 404, 'Caja no encontrada')
      return
    }
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : ''
    if (name === '') {
      fail(res, 400, 'Escribe el nombre de la caja')
      return
    }
    if (db.get('SELECT id FROM terminals WHERE name = ? AND id <> ?', name, id)) {
      fail(res, 409, 'Ya existe una caja con ese nombre')
      return
    }
    const isActive = typeof req.body?.is_active === 'boolean' ? (req.body.is_active ? 1 : 0) : undefined
    if (isActive === undefined) db.run('UPDATE terminals SET name = ? WHERE id = ?', name, id)
    else db.run('UPDATE terminals SET name = ?, is_active = ? WHERE id = ?', name, isActive, id)
    const updated = db.get<{ name: string; is_active: number }>('SELECT name, is_active FROM terminals WHERE id = ?', id)
    ok(res, { id, name: updated?.name ?? name, is_active: Number(updated?.is_active) === 1 })
  })

  router.delete('/terminals/:id', (req, res) => {
    if (!requireSettingsSession(req, res)) return
    const id = asInt(req.params.id)
    const terminal = id === null ? null : db.get<{ id: number; name: string }>('SELECT id, name FROM terminals WHERE id = ?', id)
    if (!terminal) {
      fail(res, 404, 'Caja no encontrada')
      return
    }
    const usado = Number(db.get<{ n: number }>('SELECT COUNT(*) AS n FROM orders WHERE register_id = ?', id)?.n ?? 0)
    if (usado > 0) {
      // con ventas registradas solo se desactiva: el historial tiene que seguir siendo legible
      db.run('UPDATE terminals SET is_active = 0 WHERE id = ?', id)
      ok(res, { name: terminal.name, deactivated: true, orders: usado })
      return
    }
    db.run('DELETE FROM terminals WHERE id = ?', id)
    ok(res, { name: terminal.name, deactivated: false, orders: 0 })
  })

  router.post('/auth/logout', (req, res) => {
    const header = req.headers.authorization ?? ''
    const token = header.startsWith('Bearer ') ? header.slice(7) : ''
    if (token !== '') sessions.delete(token)
    ok(res, { closed: true })
  })

  router.post('/auth/login', (req, res) => {
    const pin = typeof req.body?.pin === 'string' ? req.body.pin.trim() : ''
    if (!getSettings(db).orders_complete_pin_set) {
      fail(res, 400, 'El PIN de completado aún no está configurado en Ajustes')
      return
    }
    if (pin === '' || !completePinMatches(db, pin)) {
      fail(res, 401, 'PIN incorrecto')
      return
    }
    for (const [token, s] of sessions) {
      if (s.expiresAt < Date.now()) sessions.delete(token)
    }
    const token = randomBytes(24).toString('hex')
    sessions.set(token, { expiresAt: Date.now() + SESSION_TTL_MS })
    ok(res, { token, expires_in: Math.floor(SESSION_TTL_MS / 1000) })
  })

  router.get('/shifts', (_req, res) => {
    ok(res, db.all('SELECT id, opened_at, closed_at, cashier_name, opening_cash, closing_declared, status FROM shifts ORDER BY id DESC LIMIT 100'))
  })

  router.get('/shifts/open', (_req, res) => {
    ok(res, db.get('SELECT id, opened_at, closed_at, cashier_name, opening_cash, closing_declared, status FROM shifts WHERE status = \'open\' ORDER BY id LIMIT 1') ?? null)
  })

  router.post('/shifts/open', (req, res) => {
    const body = req.body as { cashier_name?: unknown; opening_cash?: unknown }
    const cashierName = typeof body?.cashier_name === 'string' ? body.cashier_name.trim() : ''
    const openingCash = asNumOrNull(body?.opening_cash)
    if (!cashierName) {
      fail(res, 400, 'Escribe el nombre del cajero')
      return
    }
    if (openingCash === null || openingCash < 0) {
      fail(res, 400, 'El efectivo inicial no es válido')
      return
    }
    if (db.get<{ id: number }>('SELECT id FROM shifts WHERE status = \'open\' LIMIT 1')) {
      fail(res, 409, 'Ya existe un turno abierto')
      return
    }
    const openedAt = new Date().toISOString()
    const result = db.run(
      'INSERT INTO shifts (opened_at, cashier_name, opening_cash, status) VALUES (?, ?, ?, ?)',
      openedAt,
      cashierName,
      openingCash,
      'open'
    )
    db.run('INSERT INTO activity_log (created_at, type, message) VALUES (?, ?, ?)', openedAt, 'turno', `Turno abierto por ${cashierName}`)
    ok(res, db.get('SELECT id, opened_at, closed_at, cashier_name, opening_cash, closing_declared, status FROM shifts WHERE id = ?', Number(result.lastInsertRowid)))
  })

  router.get('/employee-incidents/current', (_req, res) => {
    const period = activeEmployeeIncidentPeriod(db)
    ok(res, { period, incidents: employeeIncidentsForPeriod(db, period) })
  })

  router.post('/employee-incidents/export', (req, res) => {
    const body = req.body as { period_id?: unknown; incident_count?: unknown; last_incident_id?: unknown }
    const periodId = asInt(body?.period_id)
    const incidentCount = asInt(body?.incident_count)
    const lastIncidentId = body?.last_incident_id === null ? 0 : asInt(body?.last_incident_id)
    if (periodId === null || periodId < 1 || incidentCount === null || incidentCount < 0 || lastIncidentId === null || lastIncidentId < 0) {
      fail(res, 400, 'Los datos del periodo exportado no son válidos')
      return
    }

    const period = activeEmployeeIncidentPeriod(db)
    if (period.id !== periodId) {
      fail(res, 409, 'El periodo cambió. Actualiza la pantalla antes de exportar')
      return
    }
    const today = todayLocalISO()
    if (today < period.end_date) {
      fail(res, 409, 'El periodo se puede exportar el lunes o el martes de pago')
      return
    }

    const stats = employeeIncidentStats(db, period)
    if (stats.count !== incidentCount || stats.lastId !== lastIncidentId) {
      fail(res, 409, 'Se agregaron incidencias durante la exportación. Actualiza la lista y vuelve a exportar')
      return
    }

    const nextStart = addDaysToISO(period.end_date, 1)
    const currentWeekStart = tuesdayStart(today)
    const nextPeriodStart = nextStart > currentWeekStart ? nextStart : currentWeekStart
    const nextPeriodEnd = addDaysToISO(nextPeriodStart, 6)
    const existingPeriod = db.get<{ id: number; archived_at: string | null }>(
      'SELECT id, archived_at FROM employee_incident_periods WHERE start_date = ?',
      nextPeriodStart
    )
    if (existingPeriod && existingPeriod.archived_at === null) {
      fail(res, 409, 'Ya existe un periodo activo para la siguiente semana')
      return
    }

    const archivedAt = new Date().toISOString()
    const result = db.withTransaction(() => {
      db.run('UPDATE employee_incident_periods SET archived_at = ? WHERE id = ? AND archived_at IS NULL', archivedAt, period.id)
      db.run(
        `UPDATE employee_incidents SET period_id = ?
          WHERE period_id IS NULL AND work_date BETWEEN ? AND ?`,
        period.id,
        period.start_date,
        period.end_date
      )
      let nextId: number
      if (existingPeriod) {
        db.run(
          'UPDATE employee_incident_periods SET end_date = ?, archived_at = NULL WHERE id = ?',
          nextPeriodEnd,
          Number(existingPeriod.id)
        )
        nextId = Number(existingPeriod.id)
      } else {
        nextId = Number(db.run(
          'INSERT INTO employee_incident_periods (start_date, end_date) VALUES (?, ?)',
          nextPeriodStart,
          nextPeriodEnd
        ).lastInsertRowid)
      }
      return { id: nextId, start_date: nextPeriodStart, end_date: nextPeriodEnd }
    })
    ok(res, result)
  })

  router.get('/employee-incidents', (req, res) => {
    const all = req.query.all === '1'
    const rows = db.all<{
      id: number
      shift_id: number
      work_date: string
      employee_name: string
      work_shift: string
      incident: string
      medical_expenses: number
      vacation: number
      comments: string
      created_at: string
    }>(
      `SELECT id, shift_id, work_date, employee_name, work_shift, incident, medical_expenses,
              vacation, comments, created_at
         FROM employee_incidents
        ORDER BY work_date DESC, id DESC
        ${all ? '' : 'LIMIT 100'}`
    )
    ok(res, rows.map((row) => ({
      ...row,
      id: Number(row.id),
      shift_id: Number(row.shift_id),
      medical_expenses: Number(row.medical_expenses),
      vacation: Boolean(row.vacation)
    })))
  })

  router.post('/employee-incidents', (req, res) => {
    const body = req.body as {
      date?: unknown
      employee_name?: unknown
      work_shift?: unknown
      incident?: unknown
      medical_expenses?: unknown
      vacation?: unknown
      comments?: unknown
    }
    const workDate = typeof body?.date === 'string' ? body.date.trim() : ''
    const parsedDate = /^\d{4}-\d{2}-\d{2}$/.test(workDate) ? new Date(`${workDate}T00:00:00.000Z`) : null
    const employeeName = typeof body?.employee_name === 'string' ? body.employee_name.trim() : ''
    const workShift = typeof body?.work_shift === 'string' ? body.work_shift.trim() : ''
    const incident = typeof body?.incident === 'string' ? body.incident.trim() : ''
    const comments = typeof body?.comments === 'string' ? body.comments.trim() : ''
    const expenseValue = body?.medical_expenses
    const medicalExpenses = expenseValue === undefined || expenseValue === '' ? 0 : asNumOrNull(expenseValue)
    const vacation = body?.vacation

    if (!parsedDate || parsedDate.toISOString().slice(0, 10) !== workDate) {
      fail(res, 400, 'La fecha no es válida')
      return
    }
    if (!employeeName || employeeName.length > 120) {
      fail(res, 400, 'Escribe el nombre del empleado (máximo 120 caracteres)')
      return
    }
    if (!workShift || workShift.length > 80) {
      fail(res, 400, 'Escribe el turno laboral (máximo 80 caracteres)')
      return
    }
    if (!incident || incident.length > 500) {
      fail(res, 400, 'Escribe la falta o incidencia (máximo 500 caracteres)')
      return
    }
    if (medicalExpenses === null || medicalExpenses < 0) {
      fail(res, 400, 'Los gastos médicos deben ser un monto válido no negativo')
      return
    }
    if (typeof vacation !== 'boolean') {
      fail(res, 400, 'Indica si corresponde a vacaciones')
      return
    }
    if (comments.length > 1000) {
      fail(res, 400, 'Los comentarios no pueden exceder 1000 caracteres')
      return
    }

    const openShift = db.get<{ id: number }>("SELECT id FROM shifts WHERE status = 'open' ORDER BY id LIMIT 1")
    if (!openShift) {
      fail(res, 409, 'Abre un turno de caja antes de registrar incidencias')
      return
    }
    const period = activeEmployeeIncidentPeriod(db)
    if (workDate < period.start_date || workDate > period.end_date) {
      fail(res, 400, `La fecha debe estar dentro del periodo ${period.start_date} al ${period.end_date}`)
      return
    }

    const createdAt = new Date().toISOString()
    const result = db.run(
      `INSERT INTO employee_incidents
        (shift_id, period_id, work_date, employee_name, work_shift, incident, medical_expenses, vacation, comments, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      Number(openShift.id),
      period.id,
      workDate,
      employeeName,
      workShift,
      incident,
      medicalExpenses,
      vacation ? 1 : 0,
      comments,
      createdAt
    )
    ok(res, { id: Number(result.lastInsertRowid) })
  })

  router.post('/shifts/:id/close', (req, res) => {
    const id = asInt(req.params.id)
    const declared = asNumOrNull((req.body as { closing_declared?: unknown })?.closing_declared)
    if (id === null) {
      fail(res, 400, 'Identificador inválido')
      return
    }
    if (declared === null || declared < 0) {
      fail(res, 400, 'El efectivo declarado no es válido')
      return
    }
    const shift = db.get<{ id: number; cashier_name: string; status: string }>('SELECT id, cashier_name, status FROM shifts WHERE id = ?', id)
    if (!shift) {
      fail(res, 404, 'Turno no encontrado')
      return
    }
    if (shift.status !== 'open') {
      fail(res, 409, 'El turno ya está cerrado')
      return
    }
    const closedAt = new Date().toISOString()
    const closed = db.withTransaction(() => {
      db.run('UPDATE shifts SET closed_at = ?, closing_declared = ?, status = ? WHERE id = ?', closedAt, declared, 'closed', id)
      const snapshot = cashCutOfShift(db, id)
      if (!snapshot) throw new Error(`No se pudo guardar el corte del turno ${id}`)
      db.run('UPDATE shifts SET cut_snapshot = ? WHERE id = ?', JSON.stringify(snapshot), id)
      db.run('INSERT INTO activity_log (created_at, type, message) VALUES (?, ?, ?)', closedAt, 'turno', `Turno cerrado por ${shift.cashier_name}`)
      return db.get('SELECT id, opened_at, closed_at, cashier_name, opening_cash, closing_declared, status FROM shifts WHERE id = ?', id)
    })
    ok(res, closed)
  })

  router.get('/suppliers', (req, res) => {
    const all = req.query.all === '1'
    const shiftId = asInt(req.query.shift_id)
    const rows = db.all<{ id: number; name: string; contact: string; notes: string; is_active: number; created_at: string; paid_total: number; payments_count: number; last_payment_at: string | null }>(
      `SELECT s.id, s.name, s.contact, s.notes, s.is_active, s.created_at,
              COALESCE((SELECT SUM(sp.amount) FROM supplier_payments sp WHERE sp.supplier_id = s.id), 0) AS paid_total,
              COALESCE((SELECT COUNT(*) FROM supplier_payments sp WHERE sp.supplier_id = s.id), 0) AS payments_count,
              (SELECT MAX(sp.created_at) FROM supplier_payments sp WHERE sp.supplier_id = s.id) AS last_payment_at
       FROM suppliers s
       ${all ? '' : 'WHERE s.is_active = 1'}
       ORDER BY s.is_active DESC, s.name COLLATE NOCASE`
    )
    const paidInShift = (supplierId: number): number => {
      if (shiftId === null) return 0
      return (
        db.get<{ total: number }>('SELECT COALESCE(SUM(amount), 0) AS total FROM supplier_payments WHERE supplier_id = ? AND shift_id = ?', supplierId, shiftId)?.total ?? 0
      )
    }
    ok(
      res,
      rows.map((row) => ({
        id: Number(row.id),
        name: row.name,
        contact: row.contact,
        notes: row.notes,
        is_active: row.is_active === 1,
        created_at: row.created_at,
        paid_total: Number(row.paid_total),
        payments_count: Number(row.payments_count),
        last_payment_at: row.last_payment_at,
        paid_in_shift: paidInShift(Number(row.id))
      }))
    )
  })

  router.post('/suppliers', (req, res) => {
    const body = req.body as { name?: unknown; contact?: unknown; notes?: unknown }
    const name = typeof body?.name === 'string' ? body.name.trim() : ''
    if (!name) {
      fail(res, 400, 'Escribe el nombre del proveedor')
      return
    }
    if (db.get<{ id: number }>('SELECT id FROM suppliers WHERE lower(name) = lower(?)', name)) {
      fail(res, 409, 'Ya existe un proveedor con ese nombre')
      return
    }
    const now = new Date().toISOString()
    const result = db.run(
      'INSERT INTO suppliers (name, contact, notes, is_active, created_at) VALUES (?, ?, ?, 1, ?)',
      name,
      typeof body?.contact === 'string' ? body.contact.trim() : '',
      typeof body?.notes === 'string' ? body.notes.trim() : '',
      now
    )
    db.run('INSERT INTO activity_log (created_at, type, message) VALUES (?, ?, ?)', now, 'proveedor', `Proveedor ${name} agregado`)
    ok(res, db.get('SELECT id, name, contact, notes, is_active, created_at FROM suppliers WHERE id = ?', Number(result.lastInsertRowid)))
  })

  router.put('/suppliers/:id', (req, res) => {
    const id = asInt(req.params.id)
    if (id === null) {
      fail(res, 400, 'Identificador inválido')
      return
    }
    const current = db.get<{ id: number; name: string; contact: string; notes: string; is_active: number }>('SELECT id, name, contact, notes, is_active FROM suppliers WHERE id = ?', id)
    if (!current) {
      fail(res, 404, 'Proveedor no encontrado')
      return
    }
    const body = req.body as { name?: unknown; contact?: unknown; notes?: unknown; is_active?: unknown }
    const name = typeof body?.name === 'string' ? body.name.trim() : current.name
    if (!name) {
      fail(res, 400, 'Escribe el nombre del proveedor')
      return
    }
    const duplicate = db.get<{ id: number }>('SELECT id FROM suppliers WHERE lower(name) = lower(?) AND id <> ?', name, id)
    if (duplicate) {
      fail(res, 409, 'Ya existe un proveedor con ese nombre')
      return
    }
    const contact = typeof body?.contact === 'string' ? body.contact.trim() : current.contact
    const notes = typeof body?.notes === 'string' ? body.notes.trim() : current.notes
    const isActive = typeof body?.is_active === 'boolean' ? (body.is_active ? 1 : 0) : current.is_active
    db.run('UPDATE suppliers SET name = ?, contact = ?, notes = ?, is_active = ? WHERE id = ?', name, contact, notes, isActive, id)
    ok(res, db.get('SELECT id, name, contact, notes, is_active, created_at FROM suppliers WHERE id = ?', id))
  })

  router.delete('/suppliers/:id', (req, res) => {
    const id = asInt(req.params.id)
    if (id === null) {
      fail(res, 400, 'Identificador inválido')
      return
    }
    const supplier = db.get<{ id: number; name: string }>('SELECT id, name FROM suppliers WHERE id = ?', id)
    if (!supplier) {
      fail(res, 404, 'Proveedor no encontrado')
      return
    }
    const payments = db.get<{ c: number }>('SELECT COUNT(*) AS c FROM supplier_payments WHERE supplier_id = ?', id)?.c ?? 0
    if (Number(payments) > 0) {
      fail(res, 409, `No se puede borrar: ${supplier.name} ya tiene pagos registrados. Desactívalo en su lugar.`)
      return
    }
    db.run('DELETE FROM suppliers WHERE id = ?', id)
    db.run('INSERT INTO activity_log (created_at, type, message) VALUES (?, ?, ?)', new Date().toISOString(), 'proveedor', `Proveedor ${supplier.name} eliminado`)
    ok(res, { deleted: true })
  })

  router.get('/suppliers/:id/payments', (req, res) => {
    const id = asInt(req.params.id)
    if (id === null) {
      fail(res, 400, 'Identificador inválido')
      return
    }
    if (!db.get<{ id: number }>('SELECT id FROM suppliers WHERE id = ?', id)) {
      fail(res, 404, 'Proveedor no encontrado')
      return
    }
    const rows = db.all<{ id: number; amount: number; method: string; concept: string; created_at: string; shift_id: number }>(
      'SELECT id, amount, method, concept, created_at, shift_id FROM supplier_payments WHERE supplier_id = ? ORDER BY id DESC LIMIT 200',
      id
    )
    ok(res, rows.map((row) => ({ ...row, id: Number(row.id), amount: Number(row.amount), shift_id: Number(row.shift_id) })))
  })

  router.post('/suppliers/:id/pay', (req, res) => {
    // Pagar a un proveedor es sacar dinero de la caja: con la licencia vencida tampoco se deja.
    if (!vendeEstaCaja(req, res)) return
    const id = asInt(req.params.id)
    if (id === null) {
      fail(res, 400, 'Identificador inválido')
      return
    }
    const supplier = db.get<{ id: number; name: string; is_active: number }>('SELECT id, name, is_active FROM suppliers WHERE id = ?', id)
    if (!supplier) {
      fail(res, 404, 'Proveedor no encontrado')
      return
    }
    if (supplier.is_active !== 1) {
      fail(res, 409, 'Ese proveedor está dado de baja')
      return
    }
    const body = req.body as { amount?: unknown; method?: unknown; concept?: unknown }
    const amount = asNumOrNull(body?.amount)
    if (amount === null || amount <= 0) {
      fail(res, 400, 'El monto del pago no es válido')
      return
    }
    const method = typeof body?.method === 'string' ? body.method : ''
    if (!['cash', 'card', 'transfer'].includes(method)) {
      fail(res, 400, 'Elige cómo se le pagó al proveedor (efectivo, tarjeta o transferencia)')
      return
    }
    const openShift = db.get<{ id: number; cashier_name: string }>("SELECT id, cashier_name FROM shifts WHERE status = 'open' ORDER BY id LIMIT 1")
    if (!openShift) {
      fail(res, 409, 'Abre un turno antes de pagar a un proveedor')
      return
    }
    const concept = typeof body?.concept === 'string' ? body.concept.trim() : ''
    const now = new Date().toISOString()
    const result = db.run(
      'INSERT INTO supplier_payments (supplier_id, shift_id, method, amount, concept, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)',
      id,
      openShift.id,
      method,
      round2(amount),
      concept,
      now,
      clientIp(req)
    )
    db.run(
      'INSERT INTO activity_log (created_at, type, message) VALUES (?, ?, ?)',
      now,
      'proveedor',
      `Pago a ${supplier.name} de $${round2(amount).toFixed(2)} (${method === 'cash' ? 'efectivo' : method === 'card' ? 'tarjeta' : 'transferencia'})`
    )
    ok(res, {
      id: Number(result.lastInsertRowid),
      supplier_id: id,
      supplier_name: supplier.name,
      shift_id: Number(openShift.id),
      method,
      amount: round2(amount),
      concept,
      created_at: now
    })
  })

  router.delete('/supplier-payments/:id', (req, res) => {
    const id = asInt(req.params.id)
    if (id === null) {
      fail(res, 400, 'Identificador inválido')
      return
    }
    const payment = db.get<{ id: number; supplier_id: number; shift_id: number; method: string; amount: number }>(
      'SELECT id, supplier_id, shift_id, method, amount FROM supplier_payments WHERE id = ?',
      id
    )
    if (!payment) {
      fail(res, 404, 'El pago no existe')
      return
    }
    const shift = db.get<{ id: number; status: string; cashier_name: string }>('SELECT id, status, cashier_name FROM shifts WHERE id = ?', payment.shift_id)
    if (!shift || shift.status !== 'open') {
      fail(res, 409, 'Solo se puede deshacer un pago mientras el turno siga abierto')
      return
    }
    const supplier = db.get<{ name: string }>('SELECT name FROM suppliers WHERE id = ?', payment.supplier_id)
    db.run('DELETE FROM supplier_payments WHERE id = ?', id)
    db.run(
      'INSERT INTO activity_log (created_at, type, message) VALUES (?, ?, ?)',
      new Date().toISOString(),
      'proveedor',
      `Pago a ${supplier?.name ?? 'proveedor'} de $${Number(payment.amount).toFixed(2)} deshecho`
    )
    ok(res, { deleted: true })
  })

  router.get('/reports/summary', (req, res) => {
    const from = typeof req.query.from === 'string' ? req.query.from : todayLocalISO()
    const to = typeof req.query.to === 'string' ? req.query.to : from
    const paidWhere = `o.status IN ${PAID_STATUSES} AND o.created_at >= ? AND o.created_at < ?`
    const range: SqlValue[] = [localDayStart(from), localDayStart(to, 1)]
    const totals = db.get<{ orders: number; subtotal: number; iva: number; total: number }>(
      `SELECT COUNT(*) AS orders, COALESCE(SUM(o.subtotal), 0) AS subtotal, COALESCE(SUM(o.iva), 0) AS iva, COALESCE(SUM(o.total), 0) AS total FROM orders o WHERE ${paidWhere}`,
      ...range
    )
    const byMethod = db.all(`SELECT p.method, COALESCE(SUM(p.amount), 0) AS total, COUNT(DISTINCT p.order_id) AS orders FROM payments p JOIN orders o ON o.id = p.order_id WHERE ${paidWhere} GROUP BY p.method ORDER BY total DESC`, ...range)
    const byProduct = db.all(`SELECT oi.product_name, SUM(oi.qty) AS qty, COALESCE(SUM(oi.subtotal), 0) AS total FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE ${paidWhere} GROUP BY oi.product_name ORDER BY total DESC`, ...range)
    const byShift = db.all(`SELECT COALESCE(s.cashier_name, 'Sin turno') AS cashier_name, COUNT(o.id) AS orders, COALESCE(SUM(o.total), 0) AS total FROM orders o LEFT JOIN shifts s ON s.id = o.shift_id WHERE ${paidWhere} GROUP BY s.id ORDER BY total DESC`, ...range)
    const supplierTotals = db.get<{ total: number; cash: number }>(
      `SELECT COALESCE(SUM(sp.amount), 0) AS total, COALESCE(SUM(CASE WHEN sp.method = 'cash' THEN sp.amount ELSE 0 END), 0) AS cash
       FROM supplier_payments sp
       WHERE sp.created_at >= ? AND sp.created_at < ?`,
      localDayStart(from),
      localDayStart(to, 1)
    )
    const supplierByMethod = db.all(`SELECT method, COALESCE(SUM(amount), 0) AS total, COUNT(*) AS payments FROM supplier_payments WHERE created_at >= ? AND created_at < ? GROUP BY method ORDER BY total DESC`, localDayStart(from), localDayStart(to, 1))
    const supplierBySupplier = db.all(`SELECT s.name AS name, COUNT(sp.id) AS payments, COALESCE(SUM(sp.amount), 0) AS total FROM supplier_payments sp JOIN suppliers s ON s.id = sp.supplier_id WHERE sp.created_at >= ? AND sp.created_at < ? GROUP BY s.id ORDER BY total DESC`, localDayStart(from), localDayStart(to, 1))
    ok(res, { from, to, totals, byMethod, byProduct, byShift, suppliers: { total: Number(supplierTotals?.total ?? 0), cash: Number(supplierTotals?.cash ?? 0), byMethod: supplierByMethod, bySupplier: supplierBySupplier } })
  })

  router.get('/reports/cash-cut', (req, res) => {
    const shiftId = asInt(req.query.shift_id)
    if (shiftId === null) {
      fail(res, 400, 'El turno es obligatorio')
      return
    }
    const cut = cashCutOfShift(db, shiftId)
    if (!cut) {
      fail(res, 404, 'Turno no encontrado')
      return
    }
    ok(res, cut)
  })

  router.post('/shifts/:id/print', async (req, res) => {
    const id = asInt(req.params.id)
    if (id === null) {
      fail(res, 400, 'Identificador inválido')
      return
    }
    const cut = cashCutOfShift(db, id)
    if (!cut) {
      fail(res, 404, 'Turno no encontrado')
      return
    }
    const shift = cut.shift
    const settings = getSettings(db)
    const salesTotal = cut.byMethod.reduce((sum, row) => sum + row.total, 0)
    const ticket = buildTicket({
      brand: settings.brand_name,
      legal_name: settings.legal_name,
      rfc: settings.rfc,
      slogan: settings.slogan,
      footer: `Corte de turno · ${shift.cashier_name}`,
      order_number: shift.id,
      created_at: shift.closed_at ?? new Date().toISOString(),
      subtotal: salesTotal,
      iva: 0,
      total: salesTotal,
      received: 0,
      items: [],
      payments: cut.byMethod.map((row) => ({ method: row.method, amount: row.total, usd_amount: row.usd_total || null, change_mxn: row.usd_change || null })),
      kind: 'corte',
      notaSummary: cut.notaSummary,
      supplierPayments: cut.supplierPayments.map((row) => ({ name: row.supplier_name, method: row.method, amount: row.amount, concept: row.concept })),
      cash: {
        opening: shift.opening_cash,
        sales: cut.cashSales,
        dollarSales: cut.dollarSales,
        dollarUsd: cut.dollarUsd,
        dollarChange: cut.dollarChange,
        out: cut.cashOut,
        expected: cut.expectedCash,
        declared: cut.declaredCash
      }
    }, settings.printer.widthMM)
    ok(res, await printer.printTicket(ticket))
  })

  router.post('/orders', (req, res) => {
    if (!vendeEstaCaja(req, res)) return
    const body = req.body as {
      notes?: unknown
      payments?: unknown
      items?: unknown
      received?: unknown
      nota_label?: unknown
      apply_iva?: unknown
    }
    if (!Array.isArray(body?.items) || body.items.length === 0) {
      fail(res, 400, 'El pedido no tiene platillos')
      return
    }
    if (!Array.isArray(body?.payments) || body.payments.length === 0) {
      fail(res, 400, 'Faltan los pagos')
      return
    }
    if (body.payments.length > 1) {
      fail(res, 400, 'Selecciona un solo método de pago')
      return
    }
    const openShift = db.get<{ id: number }>('SELECT id FROM shifts WHERE status = \'open\' ORDER BY id LIMIT 1')
    if (!openShift) {
      fail(res, 409, 'Abre un turno antes de registrar ventas')
      return
    }
    const settings = getSettings(db)
    const ivaRate = settings.iva_rate
    const date = todayLocalISO()

    const menuPrices = new Map<number, number>()
    const lines: Array<{ product_id: number; qty: number; unit_price: number; subtotal: number; options: Array<{ name: string; price_delta: number }> }> = []

    for (const raw of body.items) {
      const line = raw as OrderLineInput
      const productId = asInt(line.product_id)
      const qty = asInt(line.qty)
      if (productId === null || qty === null || qty < 1) {
        fail(res, 400, 'Línea de pedido inválida')
        return
      }
      if (!menuPrices.has(productId)) {
        const menu = db.get<{ price: number }>(
          `SELECT CASE WHEN p.price_by_size = 1 THEN 0
                       ELSE COALESCE(dm.price_override, p.base_price)
                  END AS price
           FROM products p
           LEFT JOIN daily_menu dm ON dm.product_id = p.id AND dm.sell_date = ?
           WHERE p.id = ? AND p.is_active = 1`,
          date,
          productId
        )
        if (!menu) {
          fail(res, 400, `El platillo ${productId} no está disponible`)
          return
        }
        menuPrices.set(productId, menu.price)
      }
      const basePrice = menuPrices.get(productId) ?? 0

      const groups = new Map<
        number,
        {
          name: string
          min: number
          max: number
          required: boolean
          sourceCategoryId: number | null
          items: Map<number, { name: string; delta: number }>
        }
      >()
      const rows = db.all<{
        group_id: number
        group_name: string
        min_select: number
        max_select: number
        is_required: number
        source_category_id: number | null
        item_id: number | null
        item_name: string | null
        item_delta: number | null
      }>(
        `SELECT pog.option_group_id AS group_id, og.name AS group_name, og.min_select, og.max_select, og.is_required,
                og.source_category_id,
                oi.id AS item_id, oi.name AS item_name, oi.price_delta AS item_delta
         FROM product_option_groups pog
         JOIN option_groups og ON og.id = pog.option_group_id
         LEFT JOIN option_group_items oi ON oi.group_id = pog.option_group_id
         WHERE pog.product_id = ?
         ORDER BY pog.sort, oi.sort`,
        productId
      )
      for (const r of rows) {
        let g = groups.get(r.group_id)
        if (!g) {
          g = {
            name: r.group_name,
            min: r.min_select,
            max: r.max_select,
            required: r.is_required === 1,
            sourceCategoryId: r.source_category_id,
            items: new Map()
          }
          groups.set(r.group_id, g)
        }
        if (g.sourceCategoryId === null && r.item_id !== null && r.item_name !== null) {
          g.items.set(r.item_id, { name: r.item_name, delta: r.item_delta ?? 0 })
        }
      }

      for (const group of groups.values()) {
        if (group.sourceCategoryId === null) continue
        const dailyOptions = db.all<{ id: number; name: string }>(
          `SELECT p.id, p.name
           FROM products p
           JOIN categories c ON c.id = p.category_id
           JOIN daily_menu dm ON dm.product_id = p.id AND dm.sell_date = ?
           WHERE p.category_id = ? AND p.is_active = 1 AND c.is_daily_menu = 1
           ORDER BY p.sort, p.id`,
          date,
          group.sourceCategoryId
        )
        for (const item of dailyOptions) {
          group.items.set(item.id, { name: item.name, delta: 0 })
        }
      }

      const sent = new Map<number, number[]>()
      for (const opt of line.options ?? []) {
        const gid = asInt(opt.option_group_id)
        if (gid === null || !groups.has(gid)) {
          fail(res, 400, 'Grupo de opciones no pertenece al platillo')
          return
        }
        const ids: number[] = []
        for (const rawId of opt.item_ids ?? []) {
          const iid = asInt(rawId)
          if (iid === null) {
            fail(res, 400, 'Opción inválida')
            return
          }
          ids.push(iid)
        }
        sent.set(gid, ids)
      }

      const optionSnapshot: Array<{ name: string; price_delta: number }> = []
      for (const [gid, g] of groups) {
        const ids = sent.get(gid) ?? []
        const unique = new Set(ids)
        const count = unique.size
        if (count < g.min || count > g.max) {
          fail(
            res,
            400,
            `Elige entre ${g.min} y ${g.max} opciones de "${g.name}"`
          )
          return
        }
        for (const iid of unique) {
          const item = g.items.get(iid)
          if (!item) {
            fail(res, 400, 'Opción inválida para el platillo')
            return
          }
          optionSnapshot.push({ name: item.name, price_delta: item.delta })
        }
      }

      const itemUnit = basePrice + optionSnapshot.reduce((acc, o) => acc + o.price_delta, 0)
      lines.push({
        product_id: productId,
        qty,
        unit_price: round2(itemUnit),
        subtotal: round2(itemUnit * qty),
        options: optionSnapshot
      })
    }

    const allowedPayments = new Set(['cash', 'card', 'transfer', 'nota', 'dollar'])
    const payments: PaymentInput[] = []
    for (const p of body.payments) {
      const method = typeof p.method === 'string' ? p.method : ''
      const amount = typeof p.amount === 'number' ? p.amount : NaN
      if (!allowedPayments.has(method) || !Number.isFinite(amount) || amount < 0 || (method === 'dollar' && amount === 0)) {
        fail(res, 400, 'Método de pago o monto inválido')
        return
      }
      const roundedAmount = round2(amount)
      payments.push(method === 'dollar'
        ? { method, amount: round2(roundedAmount * settings.usd_exchange_rate), usd_amount: roundedAmount }
        : { method, amount: roundedAmount })
    }

    const isNota = payments.some((p) => p.method === 'nota')
    const notaLabel = typeof body?.nota_label === 'string' ? body.nota_label.trim() : ''
    if (isNota) {
      if (payments.length > 1) {
        fail(res, 400, 'El cobro por nota no se combina con otros métodos')
        return
      }
      const notaAmount = round2(settings.nota_amount)
      if (!(notaAmount > 0)) {
        fail(res, 400, 'Configura el precio de la nota en Ajustes')
        return
      }
      if (notaLabel === '' || notaLabel.length > 80) {
        fail(res, 400, 'Indica el comedor o referencia de la nota (máximo 80 caracteres)')
        return
      }
      if (/[\u0000-\u001F\u007F]/.test(notaLabel)) {
        fail(res, 400, 'La referencia de la nota no puede contener caracteres de control')
        return
      }
      payments[0] = { method: 'nota', amount: notaAmount }
    }

    const listSubtotal = round2(lines.reduce((acc, l) => acc + l.subtotal, 0))
    const applyIva = body?.apply_iva === true
    let subtotal: number
    let iva: number
    let total: number
    if (isNota) {
      total = payments[0].amount
      if (applyIva) {
        subtotal = round2(total / (1 + ivaRate))
        iva = round2(total - subtotal)
      } else {
        subtotal = total
        iva = 0
      }
    } else {
      subtotal = listSubtotal
      iva = applyIva ? round2(subtotal * ivaRate) : 0
      total = round2(subtotal + iva)
    }

    const dollarPayments = payments.filter((payment) => payment.method === 'dollar')
    if (dollarPayments.length > 1) {
      fail(res, 400, 'Solo se permite un pago en dólares por pedido')
      return
    }
    if (dollarPayments.length === 1) {
      const dollarPayment = dollarPayments[0]
      const otherTotal = payments
        .filter((payment) => payment.method !== 'dollar')
        .reduce((sum, payment) => sum + payment.amount, 0)
      const appliedDollarMxn = Math.min(dollarPayment.amount, Math.max(total - otherTotal, 0))
      dollarPayment.change_mxn = round2(dollarPayment.amount - appliedDollarMxn)
      dollarPayment.amount = appliedDollarMxn
    }

    const paid = payments.reduce((acc, p) => acc + p.amount, 0)
    const diff = round2(total - paid)
    if (Math.abs(diff) > 0.005) {
      fail(res, 400, diff > 0 ? `Los pagos no cubren el total (faltan ${diff})` : `Los pagos exceden el total por ${round2(-diff)}`)
      return
    }

    const notes = typeof body?.notes === 'string' ? body.notes.trim() : ''
    const received = !isNota && typeof body?.received === 'number' && body.received > 0 ? round2(body.received) : 0

    const now = new Date().toISOString()
    const register = registerOf(db, req)

    // El folio se calcula DENTRO de la transacción (node:sqlite es síncrono, así que dos cajas
    // cobrando al mismo tiempo no pueden sacar el mismo número) y el UNIQUE de order_number es la
    // segunda barrera: si algo se colara, truena el INSERT en vez de duplicar el ticket.
    const created = db.withTransaction(() => {
      const orderNumber = (db.get<{ m: number }>('SELECT COALESCE(MAX(order_number), 0) AS m FROM orders')?.m ?? 0) + 1
      const r = db.run(
        'INSERT INTO orders (order_number, created_at, paid_at, status, subtotal, iva, total, notes, nota_label, received, shift_id, register_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        orderNumber,
        now,
        now,
        'pendiente',
        subtotal,
        iva,
        total,
        notes,
        isNota ? notaLabel : '',
        received,
        openShift?.id ?? null,
        register?.id ?? null
      )
      const id = Number(r.lastInsertRowid)
      for (const line of lines) {
        const ir = db.run(
          'INSERT INTO order_items (order_id, product_id, product_name, unit_price, qty, subtotal) VALUES (?, ?, ?, ?, ?, ?)',
          id,
          line.product_id,
          db.get<{ name: string }>('SELECT name FROM products WHERE id = ?', line.product_id)?.name ?? `Platillo ${line.product_id}`,
          line.unit_price,
          line.qty,
          line.subtotal
        )
        const itemId = Number(ir.lastInsertRowid)
        for (const o of line.options) {
          db.run(
            'INSERT INTO order_item_options (order_item_id, option_name, price_delta) VALUES (?, ?, ?)',
            itemId,
            o.name,
            o.price_delta
          )
        }
      }
      for (const p of payments) {
        db.run('INSERT INTO payments (order_id, method, amount, usd_amount, change_mxn) VALUES (?, ?, ?, ?, ?)', id, p.method, p.amount, p.usd_amount ?? null, p.change_mxn ?? null)
      }
      return { id, orderNumber }
    })

    const orderId = created.id
    const orderNumber = created.orderNumber

    // Papas, doritos, hielo o cualquier otra cosa permanente: no es un pedido para la cocina, se
    // paga y se entrega ahí mismo. Se guarda como 'entregado' de una vez (el dinero cuenta igual).
    const aCocina = orderNeedsKitchen(db, orderId)
    if (!aCocina) {
      db.run('UPDATE orders SET status = ?, delivered_at = ?, delivered_by = ? WHERE id = ?', 'entregado', now, 'inmediato', orderId)
    }

    db.run(
      'INSERT INTO activity_log (created_at, type, message) VALUES (?, ?, ?)',
      now,
      'venta',
      aCocina
        ? `Venta #${orderNumber} registrada por $${total.toFixed(2)} (${register?.name ?? 'sin caja'}, a cocina)`
        : `Venta #${orderNumber} registrada por $${total.toFixed(2)} (${register?.name ?? 'sin caja'}, entrega inmediata)`
    )
    const summary = orderSummary(db, orderId)
    hub.broadcast({ type: 'order_created', data: summary })
    ok(res, summary)
  })

  router.post('/orders/:id/cancel', (req, res) => {
    const id = asInt(req.params.id)
    if (id === null) {
      fail(res, 400, 'Identificador inválido')
      return
    }
    const order = db.get<{ order_number: number; status: string; total: number }>(
      'SELECT order_number, status, total FROM orders WHERE id = ?',
      id
    )
    if (!order) {
      fail(res, 404, 'Pedido no encontrado')
      return
    }
    if (order.status !== 'pendiente') {
      fail(res, 400, 'Solo se puede cancelar un pedido que sigue pendiente')
      return
    }
    db.run('UPDATE orders SET status = ? WHERE id = ?', 'cancelled', id)
    db.run(
      'INSERT INTO activity_log (created_at, type, message) VALUES (?, ?, ?)',
      new Date().toISOString(),
      'venta',
      `Pedido #${order.order_number} cancelado (reembolso $${order.total.toFixed(2)})`
    )
    ok(res, orderSummary(db, id))
  })

  const markOrderComplete = (req: Request, res: Response): void => {
    const id = asInt(req.params.id)
    if (id === null) {
      fail(res, 400, 'Identificador inválido')
      return
    }
    const order = db.get<{ order_number: number; status: string }>(
      'SELECT order_number, status FROM orders WHERE id = ?',
      id
    )
    if (!order) {
      fail(res, 404, 'Pedido no encontrado')
      return
    }
    if (order.status !== 'pendiente') {
      fail(res, 400, 'Este pedido ya no está pendiente')
      return
    }
    if (!orderNeedsKitchen(db, id)) {
      fail(res, 400, 'Este pedido no pasa por la cocina')
      return
    }
    const now = new Date().toISOString()
    db.run('UPDATE orders SET status = ?, completed_at = ?, completed_by = ? WHERE id = ?', 'completado', now, clientIp(req), id)
    db.run(
      'INSERT INTO activity_log (created_at, type, message) VALUES (?, ?, ?)',
      now,
      'venta',
      `Pedido #${order.order_number} completado (surtido)`
    )
    const updated = orderSummary(db, id)
    hub.broadcast({ type: 'order_completed', data: updated })
    ok(res, updated)
  }

  router.post('/orders/:id/complete', (req, res) => {
    if (!sessionFor(req)) {
      fail(res, 401, 'No autorizado: inicia sesión desde la pantalla de completado')
      return
    }
    markOrderComplete(req, res)
  })

  router.post('/orders/:id/complete-at-register', (req, res) => {
    if (!registerOf(db, req)) {
      fail(res, 403, 'Selecciona una caja activa para completar el pedido')
      return
    }
    markOrderComplete(req, res)
  })

  router.post('/orders/:id/deliver', (req, res) => {
    const id = asInt(req.params.id)
    if (id === null) {
      fail(res, 400, 'Identificador inválido')
      return
    }
    const order = db.get<{ order_number: number; status: string }>(
      'SELECT order_number, status FROM orders WHERE id = ?',
      id
    )
    if (!order) {
      fail(res, 404, 'Pedido no encontrado')
      return
    }
    if (order.status !== 'completado') {
      fail(res, 400, 'Solo se puede entregar un pedido que la cocina ya completó')
      return
    }
    const now = new Date().toISOString()
    db.run('UPDATE orders SET status = ?, delivered_at = ?, delivered_by = ? WHERE id = ?', 'entregado', now, clientIp(req), id)
    db.run(
      'INSERT INTO activity_log (created_at, type, message) VALUES (?, ?, ?)',
      now,
      'venta',
      `Pedido #${order.order_number} entregado`
    )
    const updated = orderSummary(db, id)
    hub.broadcast({ type: 'order_delivered', data: updated })
    ok(res, updated)
  })

  router.post('/printer/test', async (req, res) => {
    if (!requireSettingsSession(req, res)) return
    ok(res, await printer.testPrint())
  })

  router.post('/orders/:id/print', async (req, res) => {
    const id = asInt(req.params.id)
    const summary = id === null ? {} : orderSummary(db, id)
    if (!summary.id) {
      fail(res, 404, 'Pedido no encontrado')
      return
    }
    const settings = getSettings(db)
    const reprint = req.body?.reprint === true
    const payments = summary.payments as unknown as TicketPayment[]
    const isNota = payments.some((p) => p.method === 'nota')
    const ticket = buildTicket(
      {
        brand: settings.brand_name,
        legal_name: settings.legal_name,
        rfc: settings.rfc,
        slogan: settings.slogan,
        footer: isNota
          ? '¡Gracias por su consumo!'
          : (summary.iva as number) > 0
            ? `Esperamos que lo disfrutes · IVA ${Math.round(settings.iva_rate * 100)}%`
            : 'Esperamos que lo disfrutes',
        order_number: summary.order_number as number,
        register_name: (summary.register_name as string | null) ?? undefined,
        reprint,
        created_at: summary.created_at as string,
        notes: summary.notes as string,
        nota_label: summary.nota_label as string,
        subtotal: summary.subtotal as number,
        iva: summary.iva as number,
        total: summary.total as number,
        received: summary.received as number,
        change: summary.change_given as number,
        items: summary.items as unknown as ReceiptItem[],
        payments,
        nota: isNota
      },
      settings.printer.widthMM
    )
    // Una sola impresión por pedido. Si ya salió y no se pidió reimpresión, se avisa con 409 en
    // vez de sacar un segundo ticket: el botón de venta reintenta solo y una falla de la impresora
    // (o doble clic) no puede generar dos copias.
    if (!reprint) {
      const yaImpreso = db.get<{ printed_at: string | null; print_count: number }>(
        'SELECT printed_at, print_count FROM orders WHERE id = ?',
        Number(summary.id)
      )
      if (yaImpreso?.printed_at) {
        fail(res, 409, 'Este ticket ya se imprimió. Usa "Reimprimir" si de verdad necesitas otra copia.')
        return
      }
    }

    const resultado = await printer.printTicket(ticket)
    const now = new Date().toISOString()
    if (resultado.ok) {
      db.run('UPDATE orders SET printed_at = ?, print_count = print_count + 1 WHERE id = ?', now, Number(summary.id))
    }
    ok(res, { ...resultado, reprint, printed_at: now, print_count: yaImpresoCount(db, Number(summary.id)) })
  })

  return router
}