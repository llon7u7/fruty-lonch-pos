import { useEffect, useRef, useState } from "react"
import { apiGet, apiPut } from "../../shared/api"
import { fmtDate, fmtMoney, todayISO } from "../../shared/format"
import type { DailyMenuItem } from "../../shared/types"

export interface BrandColors { primary?: string; secondary?: string; accent?: string; background?: string; surface?: string; text?: string; textMuted?: string }
export interface BoxPos { x: number; y: number; w: number }
export type BoxKey = "logo" | "banner" | "title" | "slogan"
export interface MenuBoxes { logo: BoxPos; banner: BoxPos; title: BoxPos; slogan: BoxPos }

const DEFAULT_COLORS: BrandColors = { primary: "#26a060", secondary: "#17352a", accent: "#dcbf40", background: "#f8f7ef", surface: "#ffffff", text: "#17352a", textMuted: "#5f6d66" }
const DEFAULT_BOXES: MenuBoxes = { logo: { x: 12, y: 6, w: 20 }, banner: { x: 10, y: 30, w: 38 }, title: { x: 10, y: 44, w: 42 }, slogan: { x: 10, y: 56, w: 38 } }

interface Loaded {
  brand_name: string
  slogan: string
  hero_image: string
  colors: BrandColors
  boxes: MenuBoxes
  saving: boolean
  saved: boolean
  menu: DailyMenuItem[]
}

function clampPct(v: number) { return Math.max(0, Math.min(100, v)) }

export default function MenuCustomizer(_props: { onNotice: (m: string) => void }): React.JSX.Element {
  const [state, setState] = useState<Loaded | null>(null)
  const [date, setDate] = useState(todayISO())
  const [dragging, setDragging] = useState<BoxKey | null>(null)
  const previewRef = useRef<HTMLDivElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const load = () => {
    Promise.all([
      apiGet<{ theme: unknown; brand: { name?: string; slogan?: string; hero_image?: string; colors?: BrandColors } }>(`/api/theme?date=${date}`),
      apiGet<DailyMenuItem[]>(`/api/daily-menu?date=${date}`)
    ]).then(([data, menu]) => {
        const theme = (data.theme ?? {}) as { colors?: BrandColors; pos?: Partial<MenuBoxes> }
        const brand = data.brand ?? {}
        setState({
          brand_name: brand.name ?? "",
          slogan: brand.slogan ?? "",
          hero_image: brand.hero_image ?? "",
          colors: { ...DEFAULT_COLORS, ...(theme.colors ?? {}) },
          boxes: { ...DEFAULT_BOXES, ...(theme.pos ?? {}) },
          saving: false,
          saved: false,
          menu
        })
      })
      .catch(() => undefined)
  }
  useEffect(load, [date])

  const schedule = () => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(save, 800)
    setState((s) => (s ? { ...s, saving: true, saved: false } : s))
  }

  const save = () => {
    const s = state
    if (!s) return
    setState((cur) => (cur ? { ...cur, saving: true, saved: false } : cur))
    apiPut<{ ok?: boolean }>("/api/theme", {
      date,
      template: "default",
      colors: s.colors,
      pos: s.boxes,
      brand: { name: s.brand_name, slogan: s.slogan, hero_image: s.hero_image }
    }).then(() => {
      setState((cur) => (cur ? { ...cur, saving: false, saved: true } : cur))
    })
  }

  if (!state) return <div className="p-6 text-sm text-zinc-500">Cargando personalizador…</div>

  const set = (patch: Partial<Loaded>) => {
    setState((s) => (s ? { ...s, ...patch } : s))
    schedule()
  }

  const colors = state.colors
  const boxes = state.boxes

  const applyTemplate = (template: 'classic' | 'clean' | 'bold'): void => {
    const presets = {
      classic: { colors: { ...colors, primary: '#26a060', secondary: '#17352a', accent: '#dcbf40', background: '#f8f7ef' }, boxes },
      clean: { colors: { ...colors, primary: '#1f2937', secondary: '#475569', accent: '#0f766e', background: '#f8fafc' }, boxes },
      bold: { colors: { ...colors, primary: '#be123c', secondary: '#7f1d1d', accent: '#fbbf24', background: '#fff1f2' }, boxes }
    }
    const preset = presets[template]
    setState((current) => current ? { ...current, colors: preset.colors, boxes: preset.boxes } : current)
    schedule()
  }

  const startDrag = (key: BoxKey, event: React.PointerEvent<HTMLDivElement>): void => {
    if (!previewRef.current) return
    event.currentTarget.setPointerCapture(event.pointerId)
    setDragging(key)
  }

  const drag = (event: React.PointerEvent<HTMLDivElement>): void => {
    if (!dragging || !previewRef.current) return
    const rect = previewRef.current.getBoundingClientRect()
    const box = boxes[dragging]
    const nextX = ((event.clientX - rect.left) / rect.width) * 100 - box.w / 2
    const nextY = ((event.clientY - rect.top) / rect.height) * 100 - 3
    setState((current) => current ? { ...current, boxes: { ...current.boxes, [dragging]: { ...box, x: clampPct(nextX), y: clampPct(nextY) } } } : current)
  }

  const finishDrag = (): void => {
    if (!dragging) return
    setDragging(null)
    schedule()
  }

  return (
    <div className="mx-auto max-w-6xl space-y-8 p-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 className="pos-title">Diseña tu menú público</h2>
          <p className="text-sm text-zinc-500">
            Elige un estilo y arrastra los elementos directamente en la vista previa. Los cambios se guardan solos.
          </p>
        </div>
        <div className="flex items-center gap-2 text-sm">
          {state.saving && <span className="text-zinc-500">Guardando…</span>}
          {state.saved && <span className="font-semibold text-emerald-600">✓ Guardado</span>}
        </div>
      </div>

      <div className="pos-card flex flex-wrap items-center gap-3" data-tone="2">
        <label className="text-sm font-semibold text-zinc-700">
          Fecha del menú
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="ml-2 rounded-lg border border-zinc-300 px-3 py-2 font-normal" />
        </label>
        <label className="text-sm font-semibold text-zinc-700">
          Plantilla
          <select className="ml-2 rounded-lg border border-zinc-300 px-3 py-2 font-normal" value="default" disabled>
            <option value="default">Fruty Lonch predeterminada</option>
          </select>
        </label>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[360px_1fr]">
        <aside className="space-y-8">
          <section className="pos-card has-tag" data-tone="0">
            <span className="pos-tag">Marca</span>
            <label className="block text-sm">
              Nombre del negocio
              <input className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2" value={state.brand_name}
                onChange={(e) => set({ brand_name: e.target.value })} />
            </label>
            <label className="mt-3 block text-sm">
              Eslogan
              <input className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2" value={state.slogan}
                onChange={(e) => set({ slogan: e.target.value })} />
            </label>
            <label className="mt-3 block text-sm">
              Imagen del banner (URL /files/…)
              <input className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2" value={state.hero_image}
                onChange={(e) => set({ hero_image: e.target.value })} />
            </label>
          </section>

          <section className="pos-card has-tag" data-tone="1">
            <span className="pos-tag">Colores</span>
            <div className="grid grid-cols-2 gap-3">
              {([["primary", "Primario"], ["secondary", "Secundario"], ["accent", "Acento"], ["background", "Fondo"], ["surface", "Tarjetas"], ["text", "Texto"]] as const).map(([k, label]) => (
                <label key={k} className="flex items-center gap-2 text-sm">
                  <input type="color" className="h-8 w-10 cursor-pointer border-0 p-0"
                    value={colors[k] ?? DEFAULT_COLORS[k] ?? "#ffffff"}
                    onChange={(e) => set({ colors: { ...colors, [k]: e.target.value } })} />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          </section>

          <section className="pos-card has-tag" data-tone="2">
            <span className="pos-tag">Estilos rápidos</span>
            <div className="grid grid-cols-3 gap-2">
              {([['classic', 'Fresco'], ['clean', 'Limpio'], ['bold', 'Vibrante']] as const).map(([key, label]) => (
                <button key={key} type="button" onClick={() => applyTemplate(key)} className="overflow-hidden rounded-xl border border-zinc-200 text-left hover:border-emerald-600">
                  <div className={`h-10 ${key === 'classic' ? 'bg-emerald-700' : key === 'clean' ? 'bg-zinc-800' : 'bg-rose-700'}`} />
                  <span className="block px-2 py-1.5 text-xs font-bold text-zinc-700">{label}</span>
                </button>
              ))}
            </div>
          </section>
        </aside>

        <section className="pos-card has-tag" data-tone="1">
          <span className="pos-tag">Vista previa en vivo</span>
          <div className="mb-3 flex items-center justify-end text-xs text-zinc-500">
            <span>Arrastra los elementos</span>
          </div>
          <div ref={previewRef} onPointerMove={drag} onPointerUp={finishDrag} onPointerLeave={finishDrag} className="relative mx-auto min-h-[520px] w-full max-w-4xl overflow-hidden rounded-2xl shadow-xl" style={{ backgroundColor: colors.background ?? DEFAULT_COLORS.background, color: colors.text ?? DEFAULT_COLORS.text, fontFamily: "system-ui, sans-serif" }}>
            <div className="relative px-5 py-4 text-center" style={{ background: `linear-gradient(135deg, ${colors.primary ?? DEFAULT_COLORS.primary}, ${colors.secondary ?? DEFAULT_COLORS.secondary})` }}>
              <div onPointerDown={(event) => startDrag('logo', event)} className="mx-auto flex w-fit cursor-move items-center gap-2 rounded-full border border-dashed border-white/50 px-2">
                <span className="grid h-8 w-8 place-items-center rounded-full bg-white/20 text-sm font-black text-white">{state.brand_name.charAt(0) || 'F'}</span>
                <span className="text-lg font-black text-white">{state.brand_name || 'Fruty Lonch'}</span>
                {state.slogan && <span className="hidden text-xs text-white/80 sm:inline">{state.slogan}</span>}
              </div>
              <div onPointerDown={(event) => startDrag('banner', event)} className="mx-auto mt-2 min-h-5 w-fit cursor-move rounded border border-dashed border-white/40 px-2 text-xs font-semibold text-white/90">
                Menú de hoy · {fmtDate(date)}
              </div>
            </div>
            <div className="space-y-5 p-5">
              {previewCategories(state.menu).map(([category, items]) => (
                <section key={category}>
                  <h3 className="mb-2 border-b-2 pb-1 text-lg font-bold" style={{ borderColor: colors.accent ?? DEFAULT_COLORS.accent, color: colors.secondary ?? DEFAULT_COLORS.secondary }}>{category}</h3>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                    {items.map((item) => (
                      <div key={item.daily_id} className="rounded-xl p-3 shadow-sm" style={{ backgroundColor: colors.surface ?? DEFAULT_COLORS.surface }}>
                        <div className="flex items-center gap-2">
                          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-lg font-black text-white" style={{ backgroundColor: colors.primary ?? DEFAULT_COLORS.primary }}>{item.name.charAt(0)}</div>
                          <div className="min-w-0 text-sm font-bold">{item.name}</div>
                        </div>
                        {item.option_groups.length > 0 && <div className="mt-2 text-[10px]" style={{ color: colors.textMuted ?? DEFAULT_COLORS.textMuted }}>{item.option_groups.map((group) => group.name).join(' · ')}</div>}
                        <div className="mt-2 inline-block rounded px-2 py-1 text-sm font-black" style={{ backgroundColor: colors.accent ?? DEFAULT_COLORS.accent }}>{fmtMoney(item.price)}</div>
                      </div>
                    ))}
                  </div>
                </section>
              ))}
              {state.menu.length === 0 && <p className="py-20 text-center text-sm" style={{ color: colors.textMuted ?? DEFAULT_COLORS.textMuted }}>No hay platillos cargados para esta fecha.</p>}
            </div>
          </div>
        </section>
      </div>
    </div>
  )
}

function previewCategories(menu: DailyMenuItem[]): Array<[string, DailyMenuItem[]]> {
  const groups = new Map<string, DailyMenuItem[]>()
  for (const item of menu) {
    const category = item.category_name || 'Otros'
    const items = groups.get(category) ?? []
    items.push(item)
    groups.set(category, items)
  }
  return [...groups.entries()]
}