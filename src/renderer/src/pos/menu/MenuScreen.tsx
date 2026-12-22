import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { apiGet, apiPost } from '../../shared/api'
import { fmtDate, fmtMoney, todayISO } from '../../shared/format'
import type { Category, DailyMenuEditorRow, Product } from '../../shared/types'
import WeekPlanner from './WeekPlanner'

function addDaysISO(base: string, days: number): string {
  const d = new Date(base + 'T00:00:00')
  d.setDate(d.getDate() + days)
  const offset = d.getTimezoneOffset()
  return new Date(d.getTime() - offset * 60000).toISOString().slice(0, 10)
}

interface Props {
  onNotice: (message: string) => void
}

export default function MenuScreen({ onNotice }: Props): React.JSX.Element {
  const [date, setDate] = useState(todayISO())
  const [products, setProducts] = useState<Product[]>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [entries, setEntries] = useState<DailyMenuEditorRow[]>([])
  const [fromDate, setFromDate] = useState('')
  const [busy, setBusy] = useState(false)
  const [view, setView] = useState<'day' | 'week'>('day')
  const overrideDrafts = useRef<Record<number, string>>({})

  const load = useCallback(async (): Promise<void> => {
    const [prods, cats, menu] = await Promise.all([
      apiGet<Product[]>('/api/products'),
      apiGet<Category[]>('/api/categories'),
      apiGet<DailyMenuEditorRow[]>(`/api/daily-menu?date=${date}&all=1`)
    ])
    const dailyCategories = cats.filter((category) => category.is_daily_menu !== 0)
    setProducts(prods.filter((product) => product.category_name === null || dailyCategories.some((category) => category.name === product.category_name)))
    setCategories(dailyCategories)
    setEntries(menu)
  }, [date])

  useEffect(() => {
    load().catch(() => onNotice('No se pudo cargar el menú'))
  }, [load, onNotice])

  const entriesById = useMemo(() => {
    const map = new Map<number, DailyMenuEditorRow>()
    for (const e of entries) map.set(e.product_id, e)
    return map
  }, [entries])

  const rows = useMemo(() => {
    const enriched = products.map((p) => {
      const entry = entriesById.get(p.id)
      return {
        product: p,
        in_menu: entry !== undefined,
        price_override: entry?.price_override ?? null,
        base_price: p.base_price,
        price_by_size: p.price_by_size
      }
    })
    const categorySort = new Map(categories.map((c, i) => [c.name, i]))
    return enriched.sort((a, b) => {
      const ca = categorySort.get(a.product.category_name ?? '') ?? 99
      const cb = categorySort.get(b.product.category_name ?? '') ?? 99
      if (ca !== cb) return ca - cb
      return a.product.sort - b.product.sort
    })
  }, [products, entriesById, categories])

  const categoriesWithItems = useMemo(() => {
    const map = new Map<string, typeof rows>()
    for (const row of rows) {
      const key = row.product.category_name ?? 'Sin categoría'
      const list = map.get(key) ?? []
      list.push(row)
      map.set(key, list)
    }
    return [...map.entries()]
  }, [rows])

  const count = entries.length
  const nextDate = addDaysISO(date, 1)
  const prevDate = addDaysISO(date, -1)

  const weekDates = useMemo(() => {
    const d = new Date(date + 'T00:00:00')
    const dow = (d.getDay() + 6) % 7
    d.setDate(d.getDate() - dow)
    const monday = addDaysISO(date, -dow)
    return Array.from({ length: 7 }, (_, i) => addDaysISO(monday, i))
  }, [date])

  const setViewTo = (next: 'day' | 'week'): void => {
    setView(next)
    if (next === 'day') {
      overrideDrafts.current = {}
      load().catch(() => onNotice('No se pudo refrescar el menú'))
    }
  }

  const onDate = (next: string): void => {
    setDate(next)
    overrideDrafts.current = {}
  }

  const runAction = async (fn: () => Promise<unknown>, successMessage: string): Promise<void> => {
    setBusy(true)
    try {
      await fn()
      onNotice(successMessage)
      await load()
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Algo salió mal')
    } finally {
      setBusy(false)
    }
  }

  const copyTo = async (target: string, from: string): Promise<void> => {
    if (target === from) return
    const text = `Copiar el menú del ${fmtDate(from)} al ${fmtDate(target)}?\nSe reemplazará lo que tenga ${fmtDate(target)}.`
    if (!window.confirm(text)) return
    setBusy(true)
    try {
      const result = await apiPost<{ copied: number }>('/api/daily-menu/copy', { from_date: from, to_date: target })
      onNotice(`Menú copiado (${result.copied} platillos)`)
      await load()
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'No se pudo copiar')
    } finally {
      setBusy(false)
    }
  }

  const toggleItem = async (product: Product, inMenu: boolean): Promise<void> => {
    if (inMenu) {
      await runAction(() => apiPost('/api/daily-menu/remove', { date, product_id: product.id }), 'Quitado del menú')
    } else {
      await runAction(() => apiPost('/api/daily-menu/upsert', { date, product_id: product.id, price_override: null }), 'Agregado al menú')
    }
  }

  const commitOverride = async (productId: number): Promise<void> => {
    const raw = overrideDrafts.current[productId] ?? ''
    delete overrideDrafts.current[productId]
    const entry = entriesById.get(productId)
    if (raw === '' && (entry?.price_override ?? null) === null) return
    const price = raw === '' ? null : Number(raw)
    if (price !== null && (!Number.isFinite(price) || price < 0)) {
      onNotice('Precio inválido')
      return
    }
    setBusy(true)
    try {
      await apiPost('/api/daily-menu/upsert', { date, product_id: productId, price_override: price })
      await load()
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'No se pudo guardar el precio')
    } finally {
      setBusy(false)
    }
  }

  const quickBtn = (label: string, target: string): React.JSX.Element => (
    <button
      onClick={() => onDate(target)}
      className={`rounded-lg px-3 py-2 text-sm font-semibold transition ${
        date === target ? 'bg-emerald-800 text-white' : 'bg-white text-zinc-600 ring-1 ring-zinc-200 hover:ring-emerald-600'
      }`}
    >
      {label}
      <span className="ml-1 text-xs opacity-70">{fmtDate(target).split(',')[0]}</span>
    </button>
  )

  const actionBtn = (label: string, onClick: () => void, disabled = false): React.JSX.Element => (
    <button
      onClick={onClick}
      disabled={busy || disabled}
      className="rounded-lg bg-white px-3 py-2 text-sm font-semibold text-zinc-700 ring-1 ring-zinc-200 hover:ring-emerald-600 disabled:opacity-40"
    >
      {label}
    </button>
  )

  return (
    <div className="flex h-full flex-col overflow-hidden p-6">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="flex rounded-xl bg-zinc-200 p-1">
          <button
            type="button"
            onClick={() => setViewTo('day')}
            className={`rounded-lg px-4 py-1.5 text-sm font-bold transition ${
              view === 'day' ? 'bg-white text-emerald-800 shadow-sm' : 'text-zinc-500 hover:text-zinc-700'
            }`}
          >
            Día
          </button>
          <button
            type="button"
            onClick={() => setViewTo('week')}
            className={`rounded-lg px-4 py-1.5 text-sm font-bold transition ${
              view === 'week' ? 'bg-white text-emerald-800 shadow-sm' : 'text-zinc-500 hover:text-zinc-700'
            }`}
          >
            Semana
          </button>
        </div>
        <div className={view === 'day' ? 'flex flex-wrap items-center gap-3' : 'hidden'}>
        <label className="flex items-center gap-2 rounded-xl bg-white px-3 py-1.5 ring-1 ring-zinc-200">
          <span className="text-sm font-semibold text-zinc-600">Fecha</span>
          <input
            type="date"
            value={date}
            onChange={(e) => onDate(e.target.value)}
            className="bg-transparent text-sm font-semibold text-zinc-800 focus:outline-none"
          />
        </label>
        {quickBtn('Ayer', prevDate)}
        {quickBtn('Hoy', todayISO())}
        {quickBtn('Mañana', nextDate)}
        <div className="mx-1 h-6 w-px bg-zinc-300" />
        {actionBtn('Copiar de ayer', () => copyTo(date, prevDate))}
        <div className="flex items-center gap-2">
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="rounded-lg bg-white px-3 py-2 text-sm ring-1 ring-zinc-200 focus:outline-none"
          />
          <button
            onClick={() => fromDate && copyTo(date, fromDate)}
            disabled={busy || !fromDate}
            className="rounded-lg bg-white px-3 py-2 text-sm font-semibold text-zinc-700 ring-1 ring-zinc-200 hover:ring-emerald-600 disabled:opacity-40"
          >
            Copiar de esa fecha
          </button>
        </div>
        <div className="mx-1 h-6 w-px bg-zinc-300" />
        {actionBtn(
          'Agregar todos',
          () => runAction(() => apiPost('/api/daily-menu/fill', { date }), 'Todos los platillos agregados')
        )}
        {actionBtn(
          'Quitar todos',
          () => {
            if (!window.confirm('Quitar TODOS los platillos del menú de esta fecha?')) return
            runAction(() => apiPost('/api/daily-menu/clear', { date }), 'Menú vaciado')
          },
          count === 0
        )}
        <span className="ml-auto rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-800">
          {count} platillos en el menú
        </span>
        </div>
      </div>

      <div className="min-h-0 flex-1">
      {view === 'week' ? (
        <WeekPlanner
          weekDates={weekDates}
          products={products}
          categories={categories}
          onNotice={onNotice}
          onOpenDate={(d) => {
            setDate(d)
            setViewTo('day')
          }}
        />
      ) : (
        <div className="pos-card h-full overflow-y-auto" data-tone="0">
        {categoriesWithItems.length === 0 ? (
          <p className="mt-10 text-center text-zinc-400">Crea platillos en el catálogo para armar el menú.</p>
        ) : (
          categoriesWithItems.map(([category, items], ci) => (
            <section key={category} className="mb-8" data-tone={ci % 3}>
              <h3 className="pos-cat-title pos-cat-title--sticky">
                {category}
              </h3>
              <div className="grid gap-2 xl:grid-cols-2">
                {items.map(({ product, in_menu, price_override }) => (
                  <div
                    key={product.id}
                    className={`flex items-center gap-3 rounded-xl border px-4 py-3 transition ${
                      in_menu ? 'border-emerald-300 bg-emerald-50/50' : 'border-zinc-200'
                    } ${product.is_active === 0 ? 'opacity-50' : ''}`}
                  >
                    <button
                      onClick={() => toggleItem(product, in_menu)}
                      className={`grid h-7 w-7 shrink-0 place-items-center rounded-md text-sm font-black transition ${
                        in_menu ? 'bg-emerald-700 text-white' : 'bg-zinc-200 text-zinc-500 hover:bg-emerald-200'
                      }`}
                      aria-label={in_menu ? 'Quitar del menú' : 'Agregar al menú'}
                    >
                      {in_menu ? '✓' : '+'}
                    </button>
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-semibold text-zinc-800">{product.name}</div>
                      <div className="text-xs text-zinc-500">
                        {product.price_by_size ? 'Precio por tamaño' : `Precio base ${fmtMoney(product.base_price)}`}
                        {product.is_active === 0 && <span className="ml-2 text-amber-600">(inactivo)</span>}
                      </div>
                    </div>
                    {product.price_by_size ? (
                      <span className="text-xs text-zinc-500">El precio se elige al seleccionar tamaño</span>
                    ) : (
                      <label className="flex items-center gap-2 text-sm text-zinc-600">
                        <span className="text-xs">Precio del día</span>
                        <span className="relative">
                          <span className="absolute top-2 left-2.5 text-xs text-zinc-400">$</span>
                          <input
                            type="number"
                            min={0}
                            step="0.01"
                            placeholder={String(product.base_price)}
                            defaultValue={price_override ?? ''}
                            disabled={!in_menu || product.is_active === 0}
                            onFocus={(e) => {
                              overrideDrafts.current[product.id] = e.target.value
                            }}
                            onChange={(e) => {
                              overrideDrafts.current[product.id] = e.target.value
                            }}
                            onBlur={() => commitOverride(product.id)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
                            }}
                            className="w-24 rounded-lg border border-zinc-200 py-2 pr-2 pl-6 text-sm disabled:bg-zinc-100 disabled:text-zinc-400 focus:border-emerald-600 focus:outline-none"
                          />
                        </span>
                      </label>
                    )}
                  </div>
                ))}
              </div>
            </section>
          ))
        )}
        </div>
      )}
      </div>
    </div>
  )
}