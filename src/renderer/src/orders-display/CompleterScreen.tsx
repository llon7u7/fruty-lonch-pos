import { useCallback, useEffect, useState } from 'react'
import { apiGet, apiPost } from '../shared/api'
import { aplicarEscalaGuardada } from '../shared/accesibilidad'
import { fmtMoney, todayISO } from '../shared/format'
import { dialWs, type WsMessage } from '../shared/ws'
import type { OrderSummary } from '../shared/types'
import { LicenciaAviso } from '../pos/components/LicenciaAviso'
import logoUrl from '../../../brand/Logo_Fruty.svg'
import bannerUrl from '../../../brand/Banner.svg'

const TOKEN_KEY = 'fruty_complete_token'
const EXIT_MS = 600

function fmtTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })
}

export default function CompleterScreen(): React.JSX.Element {
  aplicarEscalaGuardada()
  const [token, setToken] = useState<string>(() => window.localStorage.getItem(TOKEN_KEY) ?? '')
  const [pin, setPin] = useState('')
  const [busy, setBusy] = useState<'login' | 'complete' | null>(null)
  const [notice, setNotice] = useState('')
  const [orders, setOrders] = useState<OrderSummary[]>([])
  const [doneIds, setDoneIds] = useState<number[]>([])
  const [connected, setConnected] = useState(false)

  const loadOrders = useCallback((): void => {
    apiGet<OrderSummary[]>(`/api/orders?date=${todayISO()}&status=activos`)
      .then((list) => setOrders(list.filter((o) => o.kitchen).sort((a, b) => a.id - b.id)))
      .catch(() => setNotice('No se pudieron cargar los pedidos'))
  }, [])

  /** Marca el pedido como "terminado" (anima la salida) y luego lo quita de la lista. */
  const retire = (id: number): void => {
    setDoneIds((prev) => (prev.includes(id) ? prev : [...prev, id]))
    window.setTimeout(() => {
      setOrders((prev) => prev.filter((o) => o.id !== id))
      setDoneIds((prev) => prev.filter((x) => x !== id))
    }, EXIT_MS)
  }

  useEffect(() => {
    if (!token) return
    loadOrders()
    const client = dialWs()
    const unsubscribe = client.subscribe((msg: WsMessage) => {
      if (msg.type === 'connection') {
        setConnected(msg.status === 'open')
        if (msg.status === 'open') loadOrders()
        return
      }
      if (msg.type === 'heartbeat') return
      if (msg.type === 'order_created') {
        const order = msg.data as unknown as OrderSummary
        if (order && Array.isArray(order.items) && order.kitchen) {
          setOrders((prev) => {
            if (prev.some((o) => o.id === order.id)) return prev
            return [...prev, order]
          })
        }
        return
      }
      if (msg.type === 'order_completed' || msg.type === 'order_delivered') {
        const data = msg.data as unknown as { id?: number }
        if (typeof data?.id === 'number') retire(data.id)
      }
    })
    client.connect()
    const refreshWhenVisible = (): void => {
      if (document.visibilityState === 'visible') loadOrders()
    }
    document.addEventListener('visibilitychange', refreshWhenVisible)
    window.addEventListener('focus', refreshWhenVisible)
    window.addEventListener('pageshow', refreshWhenVisible)
    const timer = window.setInterval(refreshWhenVisible, 60000)
    return () => {
      unsubscribe()
      client.close()
      document.removeEventListener('visibilitychange', refreshWhenVisible)
      window.removeEventListener('focus', refreshWhenVisible)
      window.removeEventListener('pageshow', refreshWhenVisible)
      window.clearInterval(timer)
    }
  }, [token, loadOrders])

  const login = async (): Promise<void> => {
    setBusy('login')
    setNotice('')
    try {
      const data = await apiPost<{ token: string }>('/api/auth/login', { pin })
      window.localStorage.setItem(TOKEN_KEY, data.token)
      setToken(data.token)
      setPin('')
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'No se pudo iniciar sesión')
    } finally {
      setBusy(null)
    }
  }

  const logout = (): void => {
    window.localStorage.removeItem(TOKEN_KEY)
    setToken('')
    setOrders([])
    setDoneIds([])
    setNotice('')
  }

  const complete = async (order: OrderSummary): Promise<void> => {
    setBusy('complete')
    setNotice('')
    try {
      const res = await fetch(`/api/orders/${order.id}/complete`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` }
      })
      const body = (await res.json()) as { ok: boolean; error?: string }
      if (res.status === 401) {
        logout()
        setNotice('La sesión venció. Escribe el PIN de nuevo.')
        return
      }
      if (!body.ok) {
        setNotice(body.error ?? 'No se pudo completar el pedido')
        return
      }
      retire(order.id)
    } catch {
      setNotice('No se pudo completar el pedido')
    } finally {
      setBusy(null)
    }
  }

  if (!token) {
    return (
      <div className="fr-screen cmp-screen">
        <LicenciaAviso compacto />
        <img src={bannerUrl} alt="" className="menu-static-banner menu-static-banner--top" aria-hidden="true" />
        <img src={bannerUrl} alt="" className="menu-static-banner" aria-hidden="true" />

        <main className="cmp-login-main">
          <img src={logoUrl} alt="Fruty Lonch" className="cmp-login-logo" />
          <div className="fr-card cmp-login-card" data-tone="0">
            <span className="fr-tag">Cocina</span>
            <h1 className="cmp-login-title">Pantalla de completado</h1>
            <p className="cmp-login-text">Marca como completados los pedidos de comida ya surtidos.</p>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                void login()
              }}
              className="cmp-login-form"
            >
              <input
                type="password"
                inputMode="numeric"
                value={pin}
                onChange={(e) => setPin(e.target.value)}
                placeholder="PIN"
                autoFocus
                disabled={busy === 'login'}
                className="cmp-pin"
              />
              <button type="submit" disabled={busy === 'login'} className="cmp-done">
                {busy === 'login' ? 'Entrando…' : 'Entrar'}
              </button>
            </form>
            {notice && <p className="cmp-notice">{notice}</p>}
          </div>
        </main>

        <div className="menu-static-footer" />
      </div>
    )
  }

  const pendingOrders = orders.filter((o) => o.status === 'pendiente' && !doneIds.includes(o.id))
  const ready = orders.filter((o) => o.status === 'completado').length
  const pending = pendingOrders.length

  return (
    <div className="fr-screen cmp-screen">
      <img src={bannerUrl} alt="" className="menu-static-banner menu-static-banner--top" aria-hidden="true" />

      <header className="cmp-header">
        <img src={logoUrl} alt="Fruty Lonch" className="cmp-logo" />
        <div>
          <h1 className="cmp-title">Completar pedidos</h1>
          <p className="cmp-sub">Toca un pedido cuando ya esté surtido. La caja lo marca como entregado.</p>
        </div>
        <div className="cmp-tools">
          <span className="fr-chip">
            {pending} pendiente{pending === 1 ? '' : 's'}
          </span>
          {ready > 0 && <span className="fr-chip">✓ {ready} listo{ready === 1 ? '' : 's'}</span>}
          <span className={`fr-chip fr-live${connected ? '' : ' is-off'}`}>
            <i />
            {connected ? 'En vivo' : 'Sin conexión'}
          </span>
          <button type="button" onClick={logout} className="fr-btn fr-btn--ghost">
            Salir
          </button>
        </div>
      </header>

      {notice && <div className="cmp-notice cmp-notice--bar">{notice}</div>}

      <main className="cmp-main">
        {pendingOrders.length === 0 ? (
          <div className="fr-empty">
            <div className="fr-empty-plate">
              <span>✅</span>
            </div>
            <p className="fr-empty-title">No hay pedidos de comida pendientes</p>
            <p className="fr-empty-sub">
              {ready > 0 ? `Hay ${ready} pedido(s) listos que la caja todavía no ha entregado.` : 'Los nuevos pedidos aparecerán aquí en tiempo real.'}
            </p>
          </div>
        ) : (
          <div className="cmp-grid">
            {pendingOrders.map((order) => {
              const isDone = doneIds.includes(order.id)
              return (
                <article
                  key={order.id}
                  className={`fr-card cmp-card${isDone ? ' is-done' : ''}`}
                  data-tone={Math.abs(Number(order.id)) % 3}
                >
                  <span className="fr-tag">Pedido #{order.order_number}</span>

                  <div className="cmp-card-head">
                    <span className="cmp-time">{fmtTime(order.created_at)}</span>
                    <span className="fr-pill">{fmtMoney(order.total)}</span>
                  </div>

                  {(order.notes ?? '') !== '' && (
                    <p className="cmp-note">
                      <b>Nota:</b> {order.notes}
                    </p>
                  )}

                  <ul className="fr-items">
                    {(order.items ?? []).map((it) => (
                      <li key={it.id} className="fr-item">
                        <span className="fr-qty">×{it.qty}</span>
                        <div className="fr-item-line">
                          <span className="fr-item-name">{it.product_name}</span>
                          <span className="fr-item-price">{fmtMoney(it.subtotal)}</span>
                        </div>
                      </li>
                    ))}
                  </ul>

                  <button
                    type="button"
                    onClick={() => void complete(order)}
                    disabled={busy === 'complete' || isDone}
                    className="cmp-done"
                  >
                    ✓ Completado
                  </button>

                  {isDone && (
                    <div className="cmp-stamp" aria-hidden="true">
                      ✓
                    </div>
                  )}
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