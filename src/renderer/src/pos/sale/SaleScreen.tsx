import { useCallback, useEffect, useMemo, useState } from 'react'
import { apiGet, apiPost } from '../../shared/api'
import { isOnline, onConnection } from '../../shared/connection'
import { fmtMoney, todayISO } from '../../shared/format'
import { dialWs, type WsMessage } from '../../shared/ws'
import type {
  CreateOrderLine,
  DailyMenuItem,
  OptionGroup,
  OrderPayment,
  OrderSummary,
  Settings
} from '../../shared/types'
import Modal from '../components/Modal'
import PaymentModal from './PaymentModal'

interface CartLine {
  product_id: number
  name: string
  basePrice: number
  qty: number
  optionGroups: Array<{ option_group_id: number; item_ids: number[]; names: string[]; delta: number }>
}

interface OpenShift {
  cashier_name: string
}

function lineUnitPrice(line: CartLine): number {
  return line.basePrice + line.optionGroups.reduce((acc, g) => acc + g.delta, 0)
}

function lineSubtotal(line: CartLine): number {
  return lineUnitPrice(line) * line.qty
}

export default function SaleScreen(props: {
  onNotice: (msg: string) => void
}): React.JSX.Element {
  const { onNotice } = props
  const [menu, setMenu] = useState<DailyMenuItem[]>([])
  const [settings, setSettings] = useState<Settings | null>(null)
  const [cart, setCart] = useState<CartLine[]>([])
  const [categoryFilter, setCategoryFilter] = useState('')
  const [searchTerm, setSearchTerm] = useState('')
  const [notes, setNotes] = useState('')
  const [applyIva, setApplyIva] = useState(false)
  const [choosing, setChoosing] = useState<DailyMenuItem | null>(null)
  const [paying, setPaying] = useState(false)
  const [currency, setCurrency] = useState('MXN')
  const [openShift, setOpenShift] = useState<OpenShift | null>(null)
  const [conServidor, setConServidor] = useState(isOnline())

  useEffect(() => {
    apiGet<DailyMenuItem[]>(`/api/daily-menu?date=${todayISO()}&include_permanent=1`)
      .then(setMenu)
      .catch(() => setMenu([]))
    apiGet<Settings>('/api/settings')
      .then((s) => {
        setSettings(s)
        setCurrency(s.currency)
      })
      .catch(() => undefined)
    apiGet<OpenShift | null>('/api/shifts/open')
      .then(setOpenShift)
      .catch(() => setOpenShift(null))
  }, [])

  // si se cae el servidor (Caja 1 apagada o red) el botón de cobrar se bloquea solo
  useEffect(() => onConnection(setConServidor), [])

  const refreshMenu = useCallback((): void => {
    apiGet<DailyMenuItem[]>(`/api/daily-menu?date=${todayISO()}&include_permanent=1`)
      .then(setMenu)
      .catch(() => undefined)
  }, [])

  useEffect(() => {
    refreshMenu()
    const id = window.setInterval(refreshMenu, 30000)
    const client = dialWs()
    const unsubscribe = client.subscribe((msg: WsMessage) => {
      if (msg.type === 'menu_changed') refreshMenu()
    })
    client.connect()
    return () => {
      window.clearInterval(id)
      unsubscribe()
      client.close()
    }
  }, [refreshMenu])

  const ivaRate = settings?.iva_rate ?? 0.16

  const categories = useMemo(() => {
    const map = new Map<string, DailyMenuItem[]>()
    for (const item of menu) {
      const list = map.get(item.category_name) ?? []
      list.push(item)
      map.set(item.category_name, list)
    }
    return [...map.entries()]
  }, [menu])

  const visible = categoryFilter === '' ? menu : (categories.find(([n]) => n === categoryFilter) ?? [null, []])[1]
  const searchQuery = searchTerm.trim().toLocaleLowerCase()
  const filteredVisible = searchQuery
    ? visible.filter((item) => item.name.toLocaleLowerCase().includes(searchQuery))
    : visible

  const addToCart = (product: DailyMenuItem, selections: Array<{ option_group_id: number; item_ids: number[]; names: string[]; delta: number }>): void => {
    setCart((prev) => {
      const existing = prev.find(
        (l) =>
          l.product_id === product.product_id &&
          l.optionGroups.length === selections.length &&
          selections.every((g, i) => {
            const a = g.item_ids.slice().sort().join(',')
            const b = l.optionGroups[i]?.item_ids.slice().sort().join(',') ?? ''
            return a === b
          })
      )
      if (existing) {
        return prev.map((l) => (l === existing ? { ...l, qty: l.qty + 1 } : l))
      }
      const line: CartLine = {
        product_id: product.product_id,
        name: product.name,
        basePrice: product.price,
        qty: 1,
        optionGroups: selections.map((g) => ({ ...g }))
      }
      return [...prev, line]
    })
  }

  const changeQty = (index: number, delta: number): void => {
    setCart((prev) =>
      prev
        .map((l, i) => (i === index ? { ...l, qty: Math.max(0, l.qty + delta) } : l))
        .filter((l) => l.qty > 0)
    )
  }

  const subtotal = Math.round(cart.reduce((acc, l) => acc + lineSubtotal(l), 0) * 100) / 100
  const iva = applyIva ? Math.round(subtotal * ivaRate * 100) / 100 : 0
  const total = Math.round((subtotal + iva) * 100) / 100

  const placeOrder = async (payments: OrderPayment[], received = 0, notaLabel = ''): Promise<OrderSummary> => {
    const lines: CreateOrderLine[] = cart.map((l) => ({
      product_id: l.product_id,
      qty: l.qty,
      options: l.optionGroups.map((g) => ({ option_group_id: g.option_group_id, item_ids: g.item_ids }))
    }))
    const order = await apiPost<OrderSummary>('/api/orders', {
      notes,
      items: lines,
      payments,
      received,
      nota_label: notaLabel,
      apply_iva: applyIva
    })
    if (settings?.printer?.enabled) {
      apiPost<{ ok: boolean; message: string }>(`/api/orders/${order.id}/print`).catch(() => undefined)
    }
    return order
  }

  const clearCart = (): void => {
    setCart([])
    setNotes('')
  }

  return (
    <div className="pos-venta flex h-full gap-4 p-6">
      <section className="pos-card has-tag mt-4 mb-2 flex min-w-0 flex-1 flex-col" data-tone="0">
        <span className="pos-tag">Menú de hoy</span>
        <div className="mb-4 flex flex-col gap-3">
          <input
            type="search"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Buscar platillo..."
            aria-label="Buscar platillo"
            className="w-full rounded-lg border border-zinc-200 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
          />
          <div className="w-full overflow-x-auto pb-1">
            <div className="flex w-max min-w-full justify-start gap-1.5">
              <button
                onClick={() => setCategoryFilter('')}
                className={`rounded-full px-3 py-1 text-sm font-medium transition ${
                  categoryFilter === '' ? 'bg-emerald-800 text-white' : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200'
                } shrink-0`}
              >
                Todos
              </button>
              {categories.map(([cat]) => (
                <button
                  key={cat}
                  onClick={() => setCategoryFilter(cat === categoryFilter ? '' : cat)}
                  className={`rounded-full px-3 py-1 text-sm font-medium transition ${
                    categoryFilter === cat ? 'bg-emerald-800 text-white' : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200'
                  } shrink-0`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>
        </div>
        {menu.length === 0 ? (
          <p className="py-10 text-center text-sm text-zinc-400">El menú de hoy no está cargado.</p>
        ) : filteredVisible.length === 0 ? (
          <p className="py-10 text-center text-sm text-zinc-400">No se encontraron platillos.</p>
        ) : (
          <div className="grid flex-1 auto-rows-min grid-cols-2 gap-3 overflow-y-auto xl:grid-cols-3">
            {filteredVisible.map((item, idx) => (
              <button
                key={item.daily_id}
                onClick={() => (item.option_groups.length > 0 ? setChoosing(item) : addToCart(item, []))}
                className="pos-dish"
                data-tone={idx % 3}
              >
                <div className="flex items-center gap-3">
                  {item.image_path ? (
                    <img src={item.image_path} alt={item.name} className="pos-dish-photo" />
                  ) : (
                    <div className="pos-dish-letter">
                      {item.name.charAt(0)}
                    </div>
                  )}
                  <span className="pos-dish-name">{item.name}</span>
                </div>
                <span className="pos-price">
                  {item.price_by_size ? 'Por tamaño' : fmtMoney(item.price, currency)}
                </span>
                {item.option_groups.length > 0 && (
                  <span className="pos-dish-hint">Elegir opciones…</span>
                )}
              </button>
            ))}
          </div>
        )}
      </section>

      <aside className="flex w-80 shrink-0 flex-col gap-4 overflow-y-auto pt-4 pb-2">
        <div className="pos-card has-tag flex flex-1 flex-col" data-tone="1">
          <span className="pos-tag">Cuenta</span>
          <div className="mb-3 flex items-center justify-end">
            {cart.length > 0 && (
              <button onClick={clearCart} className="text-xs text-red-600 hover:underline">
                Vaciar
              </button>
            )}
          </div>
          {cart.length === 0 ? (
            <p className="py-6 text-center text-xs text-zinc-400">
              Toca un platillo del menú para agregarlo.
            </p>
          ) : (
            <div className="space-y-2">
              {cart.map((line, i) => (
                <div key={i} className="pos-line">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold text-zinc-800">{line.name}</div>
                      {line.optionGroups.length > 0 && (
                        <div className="mt-0.5 text-xs text-zinc-500">
                          {line.optionGroups.map((g) => g.names.join(', ')).join(' · ')}
                        </div>
                      )}
                    </div>
                    <span className="shrink-0 text-sm font-bold text-zinc-800">
                      {fmtMoney(lineSubtotal(line), currency)}
                    </span>
                  </div>
                  <div className="mt-2 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => changeQty(i, -1)}
                        className="pos-qty"
                      >
                        −
                      </button>
                      <span className="w-5 text-center text-sm font-bold">{line.qty}</span>
                      <button
                        onClick={() => changeQty(i, 1)}
                        className="pos-qty"
                      >
                        +
                      </button>
                    </div>
                    <div className="text-xs text-zinc-400">
                      {fmtMoney(lineUnitPrice(line), currency)} c/u
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
          {cart.length > 0 && (
            <>
              <input
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Nota (ej. sin cebolla)"
                className="mt-3 w-full rounded-lg border border-zinc-200 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              />
              <div className="pos-totals mt-3 space-y-1 pt-3 text-sm">
                <label className="flex cursor-pointer items-center justify-between py-1">
                  <span className="text-zinc-600">Cobrar IVA (solo si factura)</span>
                  <input
                    type="checkbox"
                    checked={applyIva}
                    onChange={(e) => setApplyIva(e.target.checked)}
                    className="h-4 w-4 accent-emerald-700"
                  />
                </label>
                <div className="flex justify-between text-zinc-600">
                  <span>Subtotal</span>
                  <span>{fmtMoney(subtotal, currency)}</span>
                </div>
                {applyIva && (
                  <div className="flex justify-between text-zinc-600">
                    <span>IVA ({Math.round(ivaRate * 100)}%)</span>
                    <span>{fmtMoney(iva, currency)}</span>
                  </div>
                )}
                <div className="pos-grand flex justify-between">
                  <span>Total</span>
                  <span>{fmtMoney(total, currency)}</span>
                </div>
              </div>
            </>
          )}
          <button
            onClick={() => setPaying(true)}
            disabled={cart.length === 0 || !openShift || !conServidor}
            className="pos-pay mt-4"
          >
            {!conServidor
              ? 'Sin servidor: no se puede cobrar'
              : openShift
                ? `Cobrar · ${fmtMoney(total, currency)}`
                : 'Abre un turno para cobrar'}
          </button>
          {!conServidor ? (
            <p className="mt-2 text-center text-xs font-semibold text-red-700">
              Se perdió la conexión con el servidor. No se pueden registrar pedidos hasta que vuelva.
            </p>
          ) : (
            !openShift && <p className="mt-2 text-center text-xs text-amber-700">Ve a Turnos para abrir la caja.</p>
          )}
        </div>
      </aside>

      {choosing && (
        <OptionsModal
          product={choosing}
          currency={currency}
          onCancel={() => setChoosing(null)}
          onConfirm={(selections) => {
            addToCart(choosing, selections)
            setChoosing(null)
          }}
        />
      )}
      {paying && cart.length > 0 && (
        <PaymentModal
          total={total}
          currency={currency}
          notaAmount={settings?.nota_amount ?? 0}
          usdExchangeRate={settings?.usd_exchange_rate ?? 18}
          onCancel={() => setPaying(false)}
          onConfirm={async (payments, cashReceived, notaLabel) => {
            try {
              const order = await placeOrder(payments, cashReceived, notaLabel)
              const paidBy = payments.map((p) => p.method).join(' + ')
              const destino = order.kitchen ? 'a cocina' : 'entrega inmediata'
              onNotice(`Pedido #${order.order_number} cobrado por ${fmtMoney(order.total, currency)} (${paidBy}) · ${destino}`)
              clearCart()
              setPaying(false)
            } catch (err) {
              onNotice(err instanceof Error ? err.message : 'No se pudo registrar el cobro')
            }
          }}
        />
      )}
    </div>
  )
}

interface OptionsModalProps {
  product: DailyMenuItem
  currency: string
  onCancel: () => void
  onConfirm: (selections: Array<{ option_group_id: number; item_ids: number[]; names: string[]; delta: number }>) => void
}

function OptionsModal({ product, currency, onCancel, onConfirm }: OptionsModalProps): React.JSX.Element {
  const [selected, setSelected] = useState<Map<number, number[]>>(() => new Map())

  const toggleOption = (group: OptionGroup, itemId: number): void => {
    setSelected((prev) => {
      const next = new Map(prev)
      const current = next.get(group.id) ?? []
      if (current.includes(itemId)) {
        next.set(group.id, current.filter((id) => id !== itemId))
      } else if (current.length < group.max_select) {
        next.set(group.id, [...current, itemId])
      }
      return next
    })
  }

  const allSatisfied = product.option_groups.every((g) => {
    const count = (selected.get(g.id) ?? []).length
    return count >= g.min_select && count <= g.max_select
  })

  const extraPerUnit = product.option_groups.reduce((acc, g) => {
    const ids = selected.get(g.id) ?? []
    const delta = g.items.filter((it) => ids.includes(it.id)).reduce((s, it) => s + it.price_delta, 0)
    return acc + delta
  }, 0)
  const finalPrice = product.price + extraPerUnit

  return (
    <Modal title={product.name} onClose={onCancel} wide>
      <div className="max-h-[60vh] space-y-4 overflow-y-auto pr-1">
        {product.option_groups.map((group) => {
          const chosen = selected.get(group.id) ?? []
          const left = Math.max(group.min_select - chosen.length, 0)
          return (
            <div key={group.id}>
              <div className="mb-2 flex items-center justify-between">
                <span className="text-sm font-bold text-zinc-800">
                  {group.name}
                  {group.is_required && <span className="ml-1 text-red-500">*</span>}
                </span>
                <span className="text-xs text-zinc-400">
                  {group.min_select === group.max_select
                    ? `Elige ${group.min_select}`
                    : `Elige entre ${group.min_select} y ${group.max_select}`}
                  {left > 0 && <span className="ml-1 text-amber-600">· faltan {left}</span>}
                </span>
              </div>
              {group.source_category_id !== null && (
                <p className="mb-2 text-xs text-zinc-500">
                  Elige el guisado para este taco. Para agregar tacos con distintos guisados, selecciónalos por separado.
                </p>
              )}
              {group.items.length === 0 && (
                <p className="rounded-lg border border-dashed border-zinc-200 p-3 text-center text-sm text-zinc-500">
                  No hay productos activos de esta categoría en el menú del día.
                </p>
              )}
              <div className="grid grid-cols-2 gap-2">
                {group.items.map((item) => {
                  const active = chosen.includes(item.id)
                  const full = chosen.length >= group.max_select && !active
                  return (
                    <button
                      key={item.id}
                      onClick={() => toggleOption(group, item.id)}
                      disabled={full}
                      className={`flex items-center justify-between rounded-lg border px-3 py-2 text-left text-sm transition disabled:opacity-40 ${
                        active
                          ? 'border-emerald-700 bg-emerald-800 text-white'
                          : 'border-zinc-200 text-zinc-700 hover:border-emerald-600'
                      }`}
                    >
                      <span className="font-medium">{item.name}</span>
                      <span className={active ? 'text-emerald-100' : 'text-zinc-400'}>
                        {item.price_delta > 0
                          ? `${product.price_by_size && product.price_option_group_id === group.id ? '' : '+'}${fmtMoney(item.price_delta, currency)}`
                          : ''}
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>
          )
        })}
      </div>
      <div className="mt-4 flex items-center justify-between border-t border-zinc-100 pt-3">
        <div className="text-sm">
          <span className="text-zinc-500">Total por unidad: </span>
          <span className="text-lg font-black text-emerald-800">{fmtMoney(finalPrice, currency)}</span>
        </div>
        <div className="flex gap-2">
          <button onClick={onCancel} className="rounded-lg px-4 py-2 text-sm font-medium text-zinc-600 hover:bg-zinc-100">
            Cancelar
          </button>
          <button
            onClick={() =>
              onConfirm(
                product.option_groups.map((g) => ({
                  option_group_id: g.id,
                  item_ids: selected.get(g.id) ?? [],
                  names: (selected.get(g.id) ?? []).map((id) => g.items.find((it) => it.id === id)?.name ?? ''),
                  delta: (selected.get(g.id) ?? []).reduce(
                    (s, id) => s + (g.items.find((it) => it.id === id)?.price_delta ?? 0),
                    0
                  )
                }))
              )
            }
            disabled={!allSatisfied}
            className="rounded-lg bg-emerald-800 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:bg-zinc-200 disabled:text-zinc-400"
          >
            Agregar a la cuenta
          </button>
        </div>
      </div>
    </Modal>
  )
}