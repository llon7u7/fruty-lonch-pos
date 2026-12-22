import { useEffect, useMemo, useState } from 'react'
import { apiGet, apiPost } from '../../shared/api'
import { fmtMoney, todayISO } from '../../shared/format'
import type { Category, DailyMenuEditorRow, Product } from '../../shared/types'

interface Props {
  weekDates: string[]
  products: Product[]
  categories: Category[]
  onNotice: (message: string) => void
  onOpenDate: (date: string) => void
}

function shortDay(iso: string): string {
  const d = new Date(iso + 'T00:00:00')
  return d.toLocaleDateString('es-MX', { weekday: 'short', day: 'numeric' })
}

interface DragPayload {
  id: number
  from: string
}

function rowFromProduct(p: Product): DailyMenuEditorRow {
  return {
    daily_id: null,
    product_id: p.id,
    name: p.name,
    description: p.description,
    image_path: p.image_path,
    category_name: p.category_name ?? '',
    price: p.base_price,
    price_override: null,
    base_price: p.base_price,
    price_by_size: p.price_by_size,
    price_option_group_id: p.price_option_group_id,
    sort: p.sort,
    is_active: p.is_active === 1,
    in_menu: true
  }
}

export default function WeekPlanner({ weekDates, products, categories, onNotice, onOpenDate }: Props): React.JSX.Element {
  const [week, setWeek] = useState<Record<string, DailyMenuEditorRow[]>>({})
  const [overDate, setOverDate] = useState<string | null>(null)
  const [dragId, setDragId] = useState<number | null>(null)

  useEffect(() => {
    let cancelled = false
    Promise.all(
      weekDates.map((d) => apiGet<DailyMenuEditorRow[]>(`/api/daily-menu?date=${d}&all=1`))
    )
      .then((lists) => {
        if (cancelled) return
        const map: Record<string, DailyMenuEditorRow[]> = {}
        weekDates.forEach((d, i) => {
          map[d] = lists[i]
        })
        setWeek(map)
      })
      .catch(() => onNotice('No se pudo cargar la semana'))
    return () => {
      cancelled = true
    }
  }, [weekDates, onNotice])

  const productById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products])

  const categorySort = useMemo(() => new Map(categories.map((c, i) => [c.name, i])), [categories])

  const sortedProducts = useMemo(() => {
    const list = [...products]
    list.sort((a, b) => {
      const ca = categorySort.get(a.category_name ?? '') ?? 99
      const cb = categorySort.get(b.category_name ?? '') ?? 99
      if (ca !== cb) return ca - cb
      return a.sort - b.sort
    })
    return list
  }, [products, categorySort])

  const sortRows = (rows: DailyMenuEditorRow[]): DailyMenuEditorRow[] => {
    const list = [...rows]
    list.sort((a, b) => {
      const ca = categorySort.get(a.category_name) ?? 99
      const cb = categorySort.get(b.category_name) ?? 99
      if (ca !== cb) return ca - cb
      return a.sort - b.sort
    })
    return list
  }

  const today = todayISO()

  const applyDelta = (date: string, productId: number, add: boolean): void => {
    setWeek((prev) => {
      const list = prev[date] ?? []
      if (!add) return { ...prev, [date]: list.filter((r) => r.product_id !== productId) }
      const exists = list.some((r) => r.product_id === productId)
      if (exists) return prev
      const p = productById.get(productId)
      if (!p) return prev
      return { ...prev, [date]: [...list, rowFromProduct(p)] }
    })
  }

  const add = async (date: string, productId: number): Promise<void> => {
    applyDelta(date, productId, true)
    try {
      await apiPost('/api/daily-menu/upsert', { date, product_id: productId, price_override: null })
    } catch (err) {
      applyDelta(date, productId, false)
      onNotice(err instanceof Error ? err.message : 'No se pudo agregar')
    }
  }

  const remove = async (date: string, productId: number): Promise<void> => {
    const original = week[date]?.find((r) => r.product_id === productId)
    applyDelta(date, productId, false)
    try {
      await apiPost('/api/daily-menu/remove', { date, product_id: productId })
    } catch (err) {
      if (original) {
        setWeek((prev) => {
          const list = prev[date] ?? []
          if (list.some((r) => r.product_id === productId)) return prev
          return { ...prev, [date]: [...list, original] }
        })
      }
      onNotice(err instanceof Error ? err.message : 'No se pudo quitar')
    }
  }

  const parsePayload = (e: React.DragEvent): DragPayload | null => {
    const raw = e.dataTransfer.getData('text/plain')
    if (!raw) return null
    try {
      return JSON.parse(raw) as DragPayload
    } catch {
      return null
    }
  }

  const onStart = (e: React.DragEvent, id: number, from: string): void => {
    e.dataTransfer.setData('text/plain', JSON.stringify({ id, from }))
    e.dataTransfer.effectAllowed = 'move'
    setDragId(id)
  }

  const onEnd = (e: React.DragEvent): void => {
    e.preventDefault()
    setOverDate(null)
    setDragId(null)
  }

  const onTrayDrop = (e: React.DragEvent): void => {
    e.preventDefault()
    setOverDate(null)
    const payload = parsePayload(e)
    setDragId(null)
    if (!payload || payload.from === 'tray') return
    remove(payload.from, payload.id)
  }

  const onDayDrop = (e: React.DragEvent, date: string): void => {
    e.preventDefault()
    setOverDate(null)
    const payload = parsePayload(e)
    setDragId(null)
    if (!payload || payload.from === date) return
    if (payload.from !== 'tray') remove(payload.from, payload.id)
    add(date, payload.id)
  }

  const daysInWeek = (productId: number): number =>
    weekDates.reduce((acc, d) => acc + (week[d]?.some((r) => r.product_id === productId) ? 1 : 0), 0)

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="mb-3 flex items-center gap-3 rounded-2xl bg-white px-4 py-2.5 shadow-sm">
        <span className="text-sm font-bold text-zinc-800">Semana del {shortDay(weekDates[0])} al {shortDay(weekDates[6])}</span>
        <span className="text-xs text-zinc-500">Arrastra un platillo del catálogo a un día para agregarlo, o de un día a otro para moverlo.</span>
      </div>

      <div className="flex min-h-0 flex-1 gap-3">
        <div className="flex w-64 shrink-0 flex-col overflow-hidden rounded-2xl bg-white shadow-sm">
          <div className="border-b border-zinc-100 px-4 py-2.5">
            <div className="text-sm font-bold text-zinc-800">Catálogo</div>
            <div className="text-xs text-zinc-500">{sortedProducts.length} platillos</div>
          </div>
          <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-3">
            {sortedProducts.map((p) => {
              const count = daysInWeek(p.id)
              return (
                <div
                  key={p.id}
                  draggable
                  onDragStart={(e) => onStart(e, p.id, 'tray')}
                  onDragEnd={onEnd}
                  className={`cursor-grab rounded-xl border px-3 py-2 active:cursor-grabbing ${
                    dragId === p.id ? 'border-emerald-600 bg-emerald-50 opacity-60' : 'border-zinc-200 bg-white'
                  } ${p.is_active === 0 ? 'opacity-50' : ''}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-semibold text-zinc-800">{p.name}</span>
                    {count > 0 && (
                      <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                        {count} {count === 1 ? 'día' : 'días'}
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-zinc-500">
                    {p.price_by_size ? 'Por tamaño' : fmtMoney(p.base_price)}
                    {p.is_active === 0 && <span className="ml-1 text-amber-600">(inactivo)</span>}
                  </div>
                </div>
              )
            })}
          </div>
          <div
            onDragOver={(e) => {
              e.preventDefault()
              e.dataTransfer.dropEffect = 'move'
              setOverDate('tray')
            }}
            onDragLeave={() => setOverDate((prev) => (prev === 'tray' ? null : prev))}
            onDrop={onTrayDrop}
            className={`m-3 rounded-xl border-2 border-dashed px-3 py-2 text-center text-xs font-semibold transition ${
              overDate === 'tray'
                ? 'border-red-400 bg-red-50 text-red-600'
                : 'border-zinc-300 text-zinc-400'
            }`}
          >
            Suelta aquí para quitar del día
          </div>
        </div>

        <div className="grid min-h-0 flex-1 grid-cols-7 gap-2">
          {weekDates.map((d) => {
            const rows = (week[d] ?? []).filter((r) => productById.has(r.product_id))
            return (
              <div
                key={d}
                onDragOver={(e) => {
                  e.preventDefault()
                  e.dataTransfer.dropEffect = 'move'
                  setOverDate(d)
                }}
                onDragLeave={() => setOverDate((prev) => (prev === d ? null : prev))}
                onDrop={(e) => onDayDrop(e, d)}
                className={`flex min-h-0 flex-col overflow-hidden rounded-2xl bg-white shadow-sm transition ${
                  overDate === d ? 'ring-2 ring-emerald-500' : ''
                }`}
              >
                <button
                  type="button"
                  onClick={() => onOpenDate(d)}
                  title="Ver este día"
                  className={`px-2 py-2 text-center transition hover:bg-emerald-50 ${
                    d === today ? 'bg-emerald-800 text-white' : 'bg-zinc-50'
                  }`}
                >
                  <div className={`text-[11px] font-bold uppercase ${d === today ? 'text-white' : 'text-zinc-500'}`}>
                    {shortDay(d)}
                  </div>
                  <div className={`text-xs font-bold ${d === today ? 'text-white' : 'text-zinc-700'}`}>
                    {rows.length} platillo{rows.length === 1 ? '' : 's'}
                  </div>
                </button>
                <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-1.5">
                  {rows.length === 0 && (
                    <div className="rounded-lg border border-dashed border-zinc-200 px-2 py-3 text-center text-[10px] text-zinc-300">
                      Suelta aquí
                    </div>
                  )}
                  {sortRows(rows).map((r) => (
                    <div
                      key={r.product_id}
                      draggable
                      onDragStart={(e) => onStart(e, r.product_id, d)}
                      onDragEnd={onEnd}
                      className={`group relative cursor-grab rounded-lg border px-2 py-1.5 active:cursor-grabbing ${
                        dragId === r.product_id ? 'border-emerald-600 bg-emerald-50 opacity-60' : 'border-zinc-200 bg-white'
                      }`}
                    >
                      <div className="truncate text-xs font-semibold text-zinc-800">{r.name}</div>
                      <div className="text-[10px] text-zinc-500">
                        {r.price_by_size ? 'Por tamaño' : fmtMoney(r.base_price)}
                      </div>
                      <button
                        type="button"
                        onClick={() => remove(d, r.product_id)}
                        title="Quitar de este día"
                        className="absolute top-1 right-1 hidden rounded-md bg-zinc-200 px-1.5 py-0.5 text-[10px] font-bold text-zinc-600 hover:bg-red-200 hover:text-red-700 group-hover:block"
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}