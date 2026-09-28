import { useCallback, useEffect, useRef, useState } from 'react'
import { apiGet, apiPut } from '../shared/api'
import { aplicarEscalaGuardada } from '../shared/accesibilidad'
import { todayISO } from '../shared/format'
import { dialWs, type WsMessage } from '../shared/ws'
import type { OrderSummary } from '../shared/types'
import { LicenciaAviso } from '../pos/components/LicenciaAviso'
import logoUrl from '../../../brand/Logo_Fruty.svg'
import bannerUrl from '../../../brand/Banner.svg'

interface ConnectionState {
  status: 'open' | 'closed'
}

function cardFor(order: OrderSummary, index: number): { key: string; order: OrderSummary } {
  return { key: `${order.id}-${index}`, order }
}

/** Devuelve el pedido si el mensaje es un `order_created` válido. */
function parseOrder(raw: WsMessage): OrderSummary | null {
  if (raw.type !== 'order_created') return null
  const order = raw.data as unknown as OrderSummary
  if (!order || typeof order !== 'object' || !Array.isArray(order.items)) return null
  return order
}

function fmtTime(iso?: string): string {
  if (!iso) return ''
  return new Date(iso).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })
}

export default function OrdersDisplay(): React.JSX.Element {
  aplicarEscalaGuardada()
  const [conn, setConn] = useState<ConnectionState>({ status: 'closed' })
  const [cards, setCards] = useState<Array<{ key: string; order: OrderSummary }>>([])
  const [lastUpdate, setLastUpdate] = useState<string>('')
  const [soundEnabled, setSoundEnabled] = useState(true)
  const soundEnabledRef = useRef(true)
  const audioContext = useRef<AudioContext | null>(null)

  const notifySound = (): void => {
    if (!soundEnabledRef.current) return
    const AudioContextClass = window.AudioContext ?? (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioContextClass) return
    const context = audioContext.current ?? new AudioContextClass()
    audioContext.current = context
    const oscillator = context.createOscillator()
    const gain = context.createGain()
    oscillator.frequency.value = 880
    gain.gain.value = 0.08
    oscillator.connect(gain)
    gain.connect(context.destination)
    oscillator.start()
    oscillator.stop(context.currentTime + 0.18)
  }

  useEffect(() => {
    soundEnabledRef.current = soundEnabled
  }, [soundEnabled])

  const refresh = useCallback((): void => {
    apiGet<OrderSummary[]>(`/api/orders?date=${todayISO()}&status=activos`)
      .then((orders) => setCards(orders.filter((o) => o.kitchen).map((order, index) => cardFor(order, index))))
      .catch(() => undefined)
  }, [])

  useEffect(() => {
    refresh()
    apiGet<{ orders_sound_enabled: boolean }>('/api/settings')
      .then((settings) => setSoundEnabled(settings.orders_sound_enabled))
      .catch(() => undefined)
    const client = dialWs()
    const unsubscribe = client.subscribe((msg) => {
      if (msg.type === 'connection') {
        setConn({ status: msg.status === 'open' ? 'open' : 'closed' })
        // Al (re)conectar puede haberse perdido algo: la API es la fuente de la verdad.
        if (msg.status === 'open') refresh()
        return
      }
      if (msg.type === 'heartbeat') return
      if (msg.type === 'order_completed') {
        const data = msg.data as unknown as { id?: number; status?: string }
        if (typeof data?.id === 'number') {
          setCards((prev) =>
            prev.map((c) => (c.order.id === data.id ? { ...c, order: { ...c.order, status: 'completado' } } : c))
          )
          setLastUpdate(new Date().toLocaleTimeString('es-MX'))
        }
        return
      }
      if (msg.type === 'order_delivered') {
        const data = msg.data as unknown as { id?: number }
        if (typeof data?.id === 'number') {
          setCards((prev) => prev.filter((c) => c.order.id !== data.id))
          setLastUpdate(new Date().toLocaleTimeString('es-MX'))
        }
        return
      }
      // Cualquier otro mensaje (p. ej. menu_changed) ya no dispara sonido ni tarjeta,
      // y los pedidos sin comida (solo bebidas/tiendita) tampoco ocupan lugar en cocina.
      const order = parseOrder(msg)
      if (!order || !order.kitchen) return
      setCards((prev) => {
        if (prev.some((c) => c.order.id === order.id)) return prev
        return [...prev, cardFor(order, prev.length)]
      })
      notifySound()
      setLastUpdate(new Date().toLocaleTimeString('es-MX'))
    })
    client.connect()
    return () => {
      unsubscribe()
      client.close()
    }
  }, [refresh])

  // Una pantalla de cocina nunca debe mostrar pedidos viejos: si la pestaña estuvo en segundo
  // plano, congelada o sin señal, al volver a mirarla se recargan (y de paso cada minuto).
  useEffect(() => {
    const onWake = (): void => {
      if (document.visibilityState === 'visible') refresh()
    }
    document.addEventListener('visibilitychange', onWake)
    window.addEventListener('focus', onWake)
    window.addEventListener('pageshow', onWake)
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') refresh()
    }, 60000)
    return () => {
      document.removeEventListener('visibilitychange', onWake)
      window.removeEventListener('focus', onWake)
      window.removeEventListener('pageshow', onWake)
      window.clearInterval(timer)
    }
  }, [refresh])

  const connected = conn.status === 'open'

  return (
    <div className="fr-screen ord-screen">
      <img src={bannerUrl} alt="" className="menu-static-banner menu-static-banner--top" aria-hidden="true" />

      <LicenciaAviso compacto />

      <header className="ord-header">
        <img src={logoUrl} alt="Fruty Lonch" className="ord-logo" />
        <div className="ord-titlebar">
          <h1 className="ord-title">Pedidos en curso</h1>
          <p className="ord-sub">
            Monitor del área de cocina. Abre esta dirección en la pantalla del mostrador de comida.
          </p>
        </div>
        <div className="ord-tools">
          {lastUpdate && <span className="fr-chip">Última actualización {lastUpdate}</span>}
          <button
            type="button"
            onClick={() => {
              const next = !soundEnabled
              setSoundEnabled(next)
              void apiPut('/api/settings', { orders_sound_enabled: next })
            }}
            className="fr-btn fr-btn--ghost"
          >
            {soundEnabled ? '🔔 Sonido activo' : '🔕 Sonido apagado'}
          </button>
          <span className={`fr-chip fr-live${connected ? '' : ' is-off'}`}>
            <i />
            {connected ? 'En vivo' : 'Sin conexión'}
          </span>
        </div>
      </header>

      <main className="ord-main">
        {cards.length === 0 ? (
          <div className="fr-empty">
            <div className="fr-empty-plate">
              <span>🍽️</span>
            </div>
            <p className="fr-empty-title">{connected ? 'Esperando pedidos…' : 'Conectando…'}</p>
            <p className="fr-empty-sub">
              Los platillos del menú del día que se cobren aparecerán aquí en tiempo real. Las papas, la
              tiendita y las bebidas se entregan directo y no pasan por aquí.
            </p>
          </div>
        ) : (
          <div className="ord-grid">
            {cards.map(({ key, order }) => {
              const listo = order.status === 'completado'
              const notes = (order.notes ?? '').trim()
              return (
                <article key={key} className={`fr-card ord-tile${listo ? ' is-ready' : ''}`} data-tone={Math.abs(Number(order.id)) % 3}>
                  <div className="ord-tile-head">
                    <span className="ord-tile-folio">#{order.order_number}</span>
                    <span className="ord-tile-time">{fmtTime(order.created_at)}</span>
                  </div>
                  <span className="ord-tile-state">{listo ? 'Listo' : 'Pendiente'}</span>
                  {notes !== '' && <p className="ord-tile-note">{notes}</p>}
                </article>
              )
            })}
          </div>
        )}
      </main>

      <div className="menu-static-footer" />
    </div>
  )
}