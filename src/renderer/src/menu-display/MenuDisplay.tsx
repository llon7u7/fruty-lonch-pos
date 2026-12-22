import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { apiGet } from '../shared/api'
import { aplicarEscalaGuardada } from '../shared/accesibilidad'
import { fmtMoney, fmtDate, todayISO } from '../shared/format'
import type { DailyMenuItem, Settings, ThemeResponse } from '../shared/types'
import { dialWs, type WsMessage } from '../shared/ws'
import logoUrl from '../../../brand/Logo_Fruty.svg'
import bannerUrl from '../../../brand/Banner.svg'

const LIST_MS = 20000
const SLIDE_MS = 7000

function forcedMode(): 'list' | 'slides' | null {
  const mode = new URLSearchParams(window.location.search).get('mode')
  if (mode === 'list' || mode === 'slides') return mode
  return null
}

export default function MenuDisplay(): React.JSX.Element {
  aplicarEscalaGuardada()
  const [theme, setTheme] = useState<ThemeResponse | null>(null)
  const [menu, setMenu] = useState<DailyMenuItem[]>([])
  const [mode, setMode] = useState<'list' | 'slides' | 'auto'>('list')
  const [phase, setPhase] = useState<'list' | 'slides'>('list')
  const [slideIndex, setSlideIndex] = useState(0)
  const [error, setError] = useState('')
  const autoTimers = useRef<number[]>([])

  const load = useCallback((): void => {
    const date = todayISO()
    apiGet<ThemeResponse>('/api/theme')
      .then(setTheme)
      .catch(() => setError('No se pudo cargar el tema'))
    apiGet<DailyMenuItem[]>(`/api/daily-menu?date=${date}`)
      .then(setMenu)
      .catch(() => setMenu([]))
    apiGet<Settings>('/api/settings')
      .then((s) => setMode(forcedMode() ?? s.menu_display_mode))
      .catch(() => undefined)
  }, [])

  useEffect(() => {
    load()
    const id = window.setInterval(load, 30000)
    const client = dialWs()
    const unsubscribe = client.subscribe((msg: WsMessage) => {
      if (msg.type === 'menu_changed') load()
    })
    client.connect()
    return () => {
      window.clearInterval(id)
      unsubscribe()
      client.close()
    }
  }, [load])

  useEffect(() => {
    autoTimers.current.forEach((t) => window.clearTimeout(t))
    autoTimers.current = []
    if (mode === 'slides') setPhase('slides')
    else if (mode === 'list') setPhase('list')
    else if (menu.length > 0) {
      const next = (p: 'list' | 'slides'): void => {
        setPhase(p)
        const t = window.setTimeout(
          () => next(p === 'list' ? 'slides' : 'list'),
          p === 'list' ? LIST_MS : Math.max(SLIDE_MS * menu.length, LIST_MS)
        )
        autoTimers.current.push(t)
      }
      next('list')
    }
    return () => {
      autoTimers.current.forEach((t) => window.clearTimeout(t))
      autoTimers.current = []
    }
  }, [mode, menu.length])

  useEffect(() => {
    if (menu.length === 0 || phase !== 'slides') return
    const id = window.setInterval(
      () => setSlideIndex((i) => (i + 1) % menu.length),
      SLIDE_MS
    )
    return () => window.clearInterval(id)
  }, [phase, menu.length])

  useEffect(() => {
    if (menu.length > 0 && slideIndex >= menu.length) setSlideIndex(0)
  }, [menu.length, slideIndex])

  const cssVars = useMemo(() => {
    const defaultPalette = {
      primary: '#26a060',
      secondary: '#17352a',
      accent: '#dcbf40',
      background: '#f8f7ef',
      surface: '#ffffff',
      text: '#212121',
      textMuted: '#616161'
    }
    const palette = theme?.theme.colors ?? defaultPalette
    return {
      '--color-primary': palette.primary ?? defaultPalette.primary,
      '--color-secondary': palette.secondary ?? '#17352a',
      '--color-accent': palette.accent ?? '#dcbf40',
      '--color-background': palette.background ?? '#fdf6ec',
      '--color-surface': palette.surface ?? '#ffffff',
      '--color-text': palette.text ?? '#212121',
      '--color-text-muted': palette.textMuted ?? '#616161',
      '--font-heading': theme?.theme.font.heading ?? 'system-ui, sans-serif',
      '--font-body': theme?.theme.font.body ?? 'system-ui, sans-serif'
    } as React.CSSProperties
  }, [theme])

  const categories = useMemo(() => {
    const PLATILLO = (c: string) => c !== "Bebidas" && c !== "Tiendita"
    const map = new Map<string, DailyMenuItem[]>()
    for (const item of menu) {
      if (!PLATILLO(item.category_name ?? "")) continue
      const list = map.get(item.category_name) ?? []
      list.push(item)
      map.set(item.category_name, list)
    }
    return [...map.entries()]
  }, [menu])

  const showPrices = theme?.theme.layout.showPrices ?? true
  const showCategories = theme?.theme.layout.showCategories ?? true

  if (error) {
    return <div className="grid h-full place-items-center text-red-600">{error}</div>
  }

  return (
    <div
      className="flex min-h-screen flex-col"
      style={{
        ...cssVars,
        backgroundColor: 'var(--color-background)',
        color: 'var(--color-text)',
        fontFamily: 'var(--font-body)'
      }}
    >
      {phase === 'list' || menu.length === 0 ? (
        <StaticMenuHeader name={theme?.brand.name ?? 'Fruty Lonch'} logo={logoUrl} banner={bannerUrl} date={fmtDate(todayISO())} />
      ) : null}

      {menu.length === 0 ? (
        <main className="flex flex-1 items-center justify-center p-10 text-lg" style={{ color: 'var(--color-text-muted)' }}>
          El menú de hoy aún no está cargado.
        </main>
      ) : phase === 'slides' ? (
        <SlideShow
          items={menu}
          index={slideIndex}
          onGoTo={setSlideIndex}
          showPrices={showPrices}
          name={theme?.brand.name ?? 'Fruty Lonch'}
          logo={logoUrl}
          banner={bannerUrl}
          date={fmtDate(todayISO())}
          footnote={theme?.theme.footnote}
        />
      ) : (
        <StaticMenuList categories={categories} showPrices={showPrices} showCategories={showCategories} banner={bannerUrl} />
      )}

    </div>
  )
}

/* ---------- Menú estático ---------- */

type Category = [string, DailyMenuItem[]]

/** Columnas según el ancho de pantalla (TV/monitor = 4, como la referencia). */
function columnsForWidth(w: number): number {
  if (w >= 1100) return 4
  if (w >= 760) return 3
  if (w >= 560) return 2
  return 1
}

function useColumnCount(): number {
  const [n, setN] = useState(() => columnsForWidth(window.innerWidth))
  useEffect(() => {
    const onResize = (): void => setN(columnsForWidth(window.innerWidth))
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  return n
}

/**
 * El menú viene del punto de venta, así que puede tener 3 o 15 categorías.
 * Si el contenido no cabe en pantalla, reduce la escala (--fit) hasta que quepa,
 * para que nunca se corte ni aparezca scroll en la TV.
 */
const MIN_FIT = 0.5

function useFitToScreen(ref: React.RefObject<HTMLDivElement | null>, deps: unknown[]): void {
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    let cancelled = false

    const run = (): void => {
      if (cancelled) return
      el.style.setProperty('--fit', '1')
      if (window.innerWidth < 760) return // en móvil se permite scroll
      const top = el.getBoundingClientRect().top + window.scrollY
      const available = window.innerHeight * 0.86 - top // deja libre la franja de frutas + barra roja
      let fit = 1
      for (let i = 0; i < 4; i++) {
        el.style.setProperty('--fit', String(fit))
        const h = el.offsetHeight
        if (h <= available || fit <= MIN_FIT) break
        fit = Math.max(MIN_FIT, fit * (available / h) * 0.98)
      }
    }

    run()
    window.addEventListener('resize', run)
    void document.fonts?.ready.then(run) // al cargar las fuentes cambian las medidas
    return () => {
      cancelled = true
      window.removeEventListener('resize', run)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
}

/** "$20" si es entero, "$20.50" si tiene centavos. */
function fmtPrice(value: DailyMenuItem['price']): string {
  const n = Number(value)
  if (!Number.isFinite(n)) return fmtMoney(value)
  return Number.isInteger(n) ? `$${n.toLocaleString('es-MX')}` : `$${n.toFixed(2)}`
}

function StaticMenuHeader({
  name,
  logo,
  banner,
  date
}: {
  name: string
  logo: string
  banner: string
  date: string
}): React.JSX.Element {
  return (
    <header className="menu-static-header">
      <img src={banner} alt="" className="menu-static-banner menu-static-banner--top" aria-hidden="true" />
      <div className="menu-static-titlebar">
        <h1 className="menu-static-title">Menu</h1>
        <span className="menu-static-date">Menú de hoy · {date}</span>
      </div>
      <img src={logo} alt={name} className="menu-static-logo" />
    </header>
  )
}

function StaticMenuList({
  categories,
  showPrices,
  showCategories,
  banner
}: {
  categories: Category[]
  showPrices: boolean
  showCategories: boolean
  banner: string
}): React.JSX.Element {
  const maxCols = useColumnCount()
  const cols = Math.max(1, Math.min(maxCols, categories.length))
  const gridRef = useRef<HTMLDivElement>(null)

  // Reparto por turnos (1→col 1, 2→col 2, ...): respeta el orden del punto de venta
  // y cada columna crece a su propio ritmo, igual que en la referencia.
  const columns = useMemo(() => {
    const buckets: Array<Array<{ category: Category; order: number }>> = Array.from({ length: cols }, () => [])
    categories.forEach((category, order) => buckets[order % cols].push({ category, order }))
    return buckets
  }, [categories, cols])

  useFitToScreen(gridRef, [categories, cols, showPrices, showCategories])

  return (
    <main className="menu-static-page">
      <div className="menu-static-rule" />
      {categories.length === 0 ? (
        <p className="menu-static-empty">Hoy no hay platillos en el menú.</p>
      ) : (
        <div
          ref={gridRef}
          className="menu-static-grid"
          style={{ '--cols': cols, maxWidth: cols < 4 ? `${cols * 26}em` : undefined } as React.CSSProperties}
        >
          {columns.map((column, ci) => (
            <div key={ci} className="menu-static-column">
              {column.map(({ category: [category, items], order }) => (
                <section
                  key={category}
                  className={`menu-static-category${showCategories ? ' has-title' : ''}`}
                  data-tone={order % 3}
                  style={{ '--i': order } as React.CSSProperties}
                >
                  {showCategories && <h2>{category}</h2>}
                  <ul className="menu-static-items">
                    {items.map((item) => (
                      <li key={item.daily_id} className="menu-static-item">
                        <span className="menu-static-name">{item.name}</span>
                        {showPrices && <span className="menu-static-leader" aria-hidden="true" />}
                        {showPrices && (
                          <span className="menu-static-price">
                            {item.price_by_size ? 'Por tamaño' : fmtPrice(item.price)}
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          ))}
        </div>
      )}
      <img src={banner} alt="" className="menu-static-banner" aria-hidden="true" />
      <div className="menu-static-footer" />
    </main>
  )
}

/* ---------- Menú en slides ---------- */

const TONE_COUNT = 3
const TONE_VARS = ['var(--brand-green)', 'var(--brand-red)', 'var(--brand-yellow)']

/** Burbujas de jugo que suben por la pantalla (posiciones fijas para que no "salten" al re-renderizar). */
const BUBBLES = [
  { left: 4, size: 2.4, delay: 0, dur: 15, tone: 0 },
  { left: 12, size: 1.2, delay: 5, dur: 12, tone: 2 },
  { left: 21, size: 3.2, delay: 9, dur: 18, tone: 1 },
  { left: 27, size: 1.0, delay: 14, dur: 10, tone: 1 },
  { left: 33, size: 1.6, delay: 2, dur: 13, tone: 0 },
  { left: 44, size: 2.6, delay: 11, dur: 17, tone: 2 },
  { left: 53, size: 1.3, delay: 7, dur: 11, tone: 1 },
  { left: 62, size: 3.0, delay: 3, dur: 16, tone: 0 },
  { left: 71, size: 1.8, delay: 13, dur: 14, tone: 2 },
  { left: 80, size: 2.8, delay: 6, dur: 19, tone: 1 },
  { left: 88, size: 1.4, delay: 1, dur: 12, tone: 0 },
  { left: 94, size: 2.2, delay: 10, dur: 15, tone: 2 }
]

/** Estrella de 16 picos para el sello del precio. */
const BURST_CLIP = `polygon(${Array.from({ length: 32 }, (_, i) => {
  const a = (i * Math.PI) / 16 - Math.PI / 2
  const r = i % 2 === 0 ? 50 : 43.5
  return `${(50 + r * Math.cos(a)).toFixed(2)}% ${(50 + r * Math.sin(a)).toFixed(2)}%`
}).join(', ')})`

function SlideScene({
  slide,
  tone,
  showPrices,
  leaving = false
}: {
  slide: DailyMenuItem
  tone: number
  showPrices: boolean
  leaving?: boolean
}): React.JSX.Element {
  const words = slide.name.trim().split(/\s+/)
  const price = slide.price_by_size ? 'Por tamaño' : fmtPrice(slide.price)
  return (
    <div className={`slide-scene${leaving ? ' is-leaving' : ''}`} data-tone={tone} aria-hidden={leaving || undefined}>
      <div className="slide-plate">
        <div className="slide-float">
          <div className="slide-blob" />
          <div className="slide-ring">
            <i style={{ '--r': '0deg', '--dot': 'var(--brand-red)' } as React.CSSProperties} />
            <i style={{ '--r': '120deg', '--dot': 'var(--brand-yellow)' } as React.CSSProperties} />
            <i style={{ '--r': '240deg', '--dot': 'var(--brand-green)' } as React.CSSProperties} />
          </div>
          <div className="slide-photo">
            {slide.image_path ? (
              <img src={slide.image_path} alt={slide.name} />
            ) : (
              <div className="slide-photo-empty">{slide.name.charAt(0)}</div>
            )}
          </div>
          {showPrices && (
            <div className="slide-price">
              <div className={`slide-price-burst${price.length > 5 ? ' is-long' : ''}`} style={{ clipPath: BURST_CLIP }}>
                <span>{price}</span>
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="slide-copy">
        <span className="slide-tag">{slide.category_name}</span>
        <h2 className="slide-name">
          {words.map((w, i) => (
            <span key={i} className="slide-word">
              <span style={{ '--w': i } as React.CSSProperties}>{w}</span>
            </span>
          ))}
        </h2>
        <div className="slide-rule" />
        {slide.description && <p className="slide-desc">{slide.description}</p>}
        {slide.option_groups.length > 0 && (
          <ul className="slide-chips">
            {slide.option_groups.map((g, i) => (
              <li key={g.name} style={{ '--c': i } as React.CSSProperties}>
                {g.name}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}

function SlideShow(props: {
  items: DailyMenuItem[]
  index: number
  onGoTo: (i: number) => void
  showPrices: boolean
  name: string
  logo: string
  banner: string
  date: string
  footnote?: string
}): React.JSX.Element {
  const { items, index, onGoTo, showPrices, name, logo, banner, date, footnote } = props
  const current = index < items.length ? index : 0
  const slide = items[current]
  const tone = current % TONE_COUNT

  // Al cambiar de slide, el anterior se queda 0.9 s en pantalla para animar su salida.
  const prev = useRef<{ slide: DailyMenuItem; tone: number } | null>(null)
  const [leaving, setLeaving] = useState<{ slide: DailyMenuItem; tone: number } | null>(null)
  useEffect(() => {
    const last = prev.current
    prev.current = { slide, tone }
    if (!last || last.slide.daily_id === slide.daily_id) return
    setLeaving(last)
    const t = window.setTimeout(() => setLeaving(null), 900)
    return () => window.clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slide.daily_id])

  return (
    <div
      className="slide-show"
      data-tone={tone}
      style={{ '--slide-ms': `${SLIDE_MS}ms` } as React.CSSProperties}
    >
      <div className="slide-aura" aria-hidden="true" />
      <div className="slide-bubbles" aria-hidden="true">
        {BUBBLES.map((b, i) => (
          <span
            key={i}
            className="slide-bubble"
            style={
              {
                left: `${b.left}%`,
                width: `${b.size}em`,
                height: `${b.size}em`,
                animationDelay: `-${b.delay}s`,
                animationDuration: `${b.dur}s`,
                '--c': TONE_VARS[b.tone]
              } as React.CSSProperties
            }
          />
        ))}
      </div>

      <img src={banner} alt="" className="menu-static-banner menu-static-banner--top" aria-hidden="true" />
      <img src={banner} alt="" className="menu-static-banner" aria-hidden="true" />
      <img src={logo} alt={name} className="menu-static-logo slide-logo" />

      <div className="slide-stage">
        {leaving && (
          <SlideScene key={`out-${leaving.slide.daily_id}`} slide={leaving.slide} tone={leaving.tone} showPrices={showPrices} leaving />
        )}
        <SlideScene key={slide.daily_id} slide={slide} tone={tone} showPrices={showPrices} />
      </div>

      <div className="slide-progress">
        <span className="slide-date">Menú de hoy · {date}</span>
        <div className="slide-dots" data-dense={items.length > 14 || undefined}>
          {items.map((item, i) => (
            <button
              key={item.daily_id}
              type="button"
              onClick={() => onGoTo(i)}
              aria-label={`Ver ${item.name}`}
              className={`slide-dot${i === current ? ' is-active' : ''}`}
              data-tone={i % TONE_COUNT}
            >
              {i === current && <span key={`fill-${slide.daily_id}`} className="slide-dot-fill" />}
            </button>
          ))}
        </div>
        <span className="slide-count">
          {current + 1} / {items.length}
        </span>
      </div>

      <div className="menu-static-footer">{footnote && <span className="slide-footnote">{footnote}</span>}</div>
    </div>
  )
}