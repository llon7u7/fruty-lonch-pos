import { useCallback, useEffect, useState } from 'react'
import { apiGet, apiPost } from '../../shared/api'
import { fmtDateTime, fmtMoney, todayISO } from '../../shared/format'
import { dialWs, type WsMessage } from '../../shared/ws'
import type { OrderSummary } from '../../shared/types'

export default function OrdersScreen({ onNotice }: { onNotice: (message: string) => void }): React.JSX.Element {
  const [orders, setOrders] = useState<OrderSummary[]>([])
  const [busy, setBusy] = useState<number | null>(null)

  const load = useCallback((): void => {
    apiGet<OrderSummary[]>(`/api/orders?date=${todayISO()}&status=activos`)
      .then((list) => setOrders([...list].sort((a, b) => a.id - b.id)))
      .catch((err) => onNotice(err instanceof Error ? err.message : 'No se pudieron cargar los pedidos'))
  }, [onNotice])

  useEffect(() => {
    load()
    const client = dialWs()
    const unsubscribe = client.subscribe((msg: WsMessage) => {
      if (msg.type === 'order_created') {
        const order = msg.data as unknown as OrderSummary
        if (order && typeof order === 'object') load()
        return
      }
      if (msg.type === 'order_completed' || msg.type === 'order_delivered') load()
    })
    client.connect()
    return () => {
      unsubscribe()
      client.close()
    }
  }, [load])

  const print = async (order: OrderSummary, reprint: boolean): Promise<void> => {
    setBusy(order.id)
    try {
      const r = await apiPost<{ ok: boolean; message: string }>(`/api/orders/${order.id}/print`, { reprint })
      onNotice(r.message)
      load()
    } catch (err) {
      onNotice(err instanceof Error ? err.message : reprint ? 'No se pudo reimprimir' : 'No se pudo imprimir')
    } finally {
      setBusy(null)
    }
  }

  const deliver = async (order: OrderSummary): Promise<void> => {
    setBusy(order.id)
    try {
      await apiPost(`/api/orders/${order.id}/deliver`)
      setOrders((prev) => prev.filter((o) => o.id !== order.id))
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'No se pudo marcar como entregado')
      load()
    } finally {
      setBusy(null)
    }
  }

  const complete = async (order: OrderSummary): Promise<void> => {
    setBusy(order.id)
    try {
      await apiPost(`/api/orders/${order.id}/complete-at-register`)
      onNotice(`Pedido #${order.order_number} marcado como completado`)
      load()
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'No se pudo completar el pedido')
    } finally {
      setBusy(null)
    }
  }

  const pending = orders.filter((o) => o.status === 'pendiente')
  const ready = orders.filter((o) => o.status === 'completado')

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="mx-auto max-w-5xl space-y-6">
        <div>
          <h2 className="pos-title">Pedidos</h2>
          <p className="mt-1 text-sm text-zinc-500">
            Si cocina no puede marcar un pedido como completado, puedes hacerlo aquí desde la caja. Después podrás entregarlo.
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <Metric label="Pendientes" value={String(pending.length)} tone={2} />
          <Metric label="Listos para entregar" value={String(ready.length)} tone={0} />
          <Metric label="Total en el turno" value={String(orders.length)} tone={1} />
        </div>

        {orders.length === 0 && (
          <p className="pos-card p-6 text-center text-sm text-zinc-500">
            No hay pedidos activos. Cada pedido cobrado aparecerá aquí.
          </p>
        )}

        {pending.length > 0 && (
          <section className="space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wide text-zinc-500">En cocina</h3>
            {pending.map((order) => (
              <Row
                key={order.id}
                order={order}
                busy={busy === order.id}
                onDeliver={() => void deliver(order)}
                onComplete={() => void complete(order)}
                onPrint={() => void print(order, false)}
                onReprint={() => void print(order, true)}
              />
            ))}
          </section>
        )}

        {ready.length > 0 && (
          <section className="space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wide text-emerald-700">Listos para entregar</h3>
            {ready.map((order) => (
              <Row
                key={order.id}
                order={order}
                busy={busy === order.id}
                onDeliver={() => void deliver(order)}
                onPrint={() => void print(order, false)}
                onReprint={() => void print(order, true)}
              />
            ))}
          </section>
        )}
      </div>
    </div>
  )
}

function Row({
  order,
  busy,
  onDeliver,
  onComplete,
  onPrint,
  onReprint
}: {
  order: OrderSummary
  busy: boolean
  onDeliver: () => void
  onComplete?: () => void
  onPrint: () => void
  onReprint: () => void
}): React.JSX.Element {
  const listo = order.status === 'completado'
  return (
    <article className="pos-card flex flex-wrap items-center justify-between gap-4 p-4" data-tone={listo ? 0 : 2}>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-3">
          <span className="pos-num text-2xl">#{order.order_number}</span>
          <span className="text-xs font-semibold text-zinc-500">
            {fmtDateTime(order.created_at)} · {fmtMoney(order.total)}
          </span>
          <span
            className={`rounded-full px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide ${
              listo ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
            }`}
          >
            {listo ? 'Completado' : 'Pendiente'}
          </span>
        </div>
        {(order.notes ?? '').trim() !== '' && <p className="mt-1 text-sm font-semibold text-zinc-800">{order.notes}</p>}
        <ul className="mt-2 space-y-0.5 text-sm text-zinc-600">
          {(order.items ?? []).map((item) => (
            <li key={item.id}>
              <span className="font-bold">×{item.qty}</span> {item.product_name}
              {item.options.length > 0 && (
                <span className="text-zinc-500"> ({item.options.map((o) => o.name).join(', ')})</span>
              )}
            </li>
          ))}
        </ul>
      </div>
      <div className="flex flex-col items-end gap-2">
        {order.printed_at ? (
          <button
            type="button"
            onClick={onReprint}
            disabled={busy}
            title={`Ya se imprimió ${order.print_count} ${order.print_count === 1 ? 'vez' : 'veces'}`}
            className="rounded-lg border border-zinc-300 px-4 py-2.5 text-sm font-bold text-zinc-600 hover:border-emerald-600 hover:text-emerald-800 disabled:opacity-50"
          >
            Reimprimir ticket
          </button>
        ) : (
          <button
            type="button"
            onClick={onPrint}
            disabled={busy}
            title="Este ticket nunca salió: la impresora falló o faltaba configuración"
            className="rounded-lg border border-amber-400 bg-amber-50 px-4 py-2.5 text-sm font-bold text-amber-700 hover:bg-amber-100 disabled:opacity-50"
          >
            {busy ? 'Imprimiendo…' : 'Ticket sin imprimir · imprimir'}
          </button>
        )}
        {listo ? (
          <button
            type="button"
            onClick={onDeliver}
            disabled={busy}
            className="rounded-lg bg-emerald-800 px-5 py-2.5 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            {busy ? 'Marcando…' : 'Entregado'}
          </button>
        ) : (
          <button
            type="button"
            onClick={onComplete}
            disabled={busy}
            className="rounded-lg bg-emerald-800 px-5 py-2.5 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            Marcar completado
          </button>
        )}
      </div>
    </article>
  )
}

function Metric({ label, value, tone = 0 }: { label: string; value: string; tone?: number }): React.JSX.Element {
  return (
    <div className="pos-metric" data-tone={tone}>
      <div className="pos-metric-label">{label}</div>
      <div className="pos-metric-value">{value}</div>
    </div>
  )
}
