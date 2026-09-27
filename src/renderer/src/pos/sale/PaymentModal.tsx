import { useMemo, useState } from 'react'
import { fmtMoney } from '../../shared/format'
import type { OrderPayment, PaymentMethod } from '../../shared/types'
import Modal from '../components/Modal'

const METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: 'Efectivo',
  card: 'Tarjeta',
  transfer: 'Transferencia',
  nota: 'Nota'
}

const BILLS = [20, 50, 100, 200, 500]

export default function PaymentModal(props: {
  total: number
  currency: string
  notaAmount: number
  onCancel: () => void
  onConfirm: (payments: OrderPayment[], received: number) => void
}): React.JSX.Element {
  const { total, currency, notaAmount, onCancel, onConfirm } = props
  const [enabled, setEnabled] = useState<Record<PaymentMethod, boolean>>({
    cash: true,
    card: false,
    transfer: false,
    nota: false
  })
  const [cardAmount, setCardAmount] = useState(0)
  const [transferAmount, setTransferAmount] = useState(0)
  const [cashReceived, setCashReceived] = useState(0)

  const nonCash = (enabled.card ? cardAmount : 0) + (enabled.transfer ? transferAmount : 0)
  const remaining = total - nonCash
  const change = enabled.cash ? cashReceived - Math.max(remaining, 0) : 0
  const overshoot = nonCash > total + 0.005
  const cashEnough = cashReceived + 0.005 >= Math.max(remaining, 0)
  const canConfirm = enabled.nota
    ? notaAmount > 0
    : !overshoot && (enabled.cash ? cashEnough : Math.abs(nonCash - total) <= 0.005)
  const chargeLabel = enabled.nota ? notaAmount : total

  const summary = useMemo(() => {
    const list: OrderPayment[] = []
    if (enabled.nota) {
      if (notaAmount > 0) list.push({ method: 'nota', amount: Math.round(notaAmount * 100) / 100 })
      return list
    }
    if (enabled.cash && remaining > 0.001) list.push({ method: 'cash', amount: Math.round(remaining * 100) / 100 })
    if (enabled.card && cardAmount > 0.001) list.push({ method: 'card', amount: Math.round(cardAmount * 100) / 100 })
    if (enabled.transfer && transferAmount > 0.001)
      list.push({ method: 'transfer', amount: Math.round(transferAmount * 100) / 100 })
    return list
  }, [enabled, cashReceived, cardAmount, transferAmount, remaining, notaAmount])

  const toggle = (m: PaymentMethod): void => {
    const turningOn = !enabled[m]
    if (m === 'nota') {
      setEnabled(
        turningOn
          ? { cash: false, card: false, transfer: false, nota: true }
          : { cash: true, card: false, transfer: false, nota: false }
      )
      if (turningOn) setCashReceived(0)
      return
    }
    const next = { ...enabled, [m]: turningOn }
    if (turningOn) next.nota = false
    if (!turningOn) {
      if (m === 'card') setCardAmount(0)
      if (m === 'transfer') setTransferAmount(0)
    }
    setEnabled(next)
  }

  return (
    <Modal title="Cobrar" onClose={onCancel}>
      <div className="pos-ticket mb-4">
        <div className="pos-ticket-label">{enabled.nota ? 'Se cobra (nota)' : 'Total a cobrar'}</div>
        <div className="pos-ticket-total">{fmtMoney(chargeLabel, currency)}</div>
      </div>

      <div className="space-y-3">
        {(Object.keys(METHOD_LABELS) as PaymentMethod[]).map((m) => (
          <div key={m} className={`pos-method${enabled[m] ? ' is-on' : ''}`}>
            <label className="flex items-center gap-2 text-sm font-semibold text-zinc-800">
              <input type="checkbox" checked={enabled[m]} onChange={() => toggle(m)} className="h-4 w-4" />
              {METHOD_LABELS[m]}
            </label>
            {enabled[m] && m === 'cash' && (
              <div className="mt-2">
                <div className="flex flex-wrap gap-1.5">
                  {BILLS.map((b) => (
                    <button
                      key={b}
                      onClick={() => setCashReceived((v) => v + b)}
                      className="pos-bill"
                    >
                      ${b}
                    </button>
                  ))}
                  <button
                    onClick={() => setCashReceived(remaining >= 0 ? remaining : 0)}
                    className="pos-bill pos-bill--soft"
                  >
                    Justo
                  </button>
                  <button
                    onClick={() => setCashReceived(0)}
                    className="rounded-lg px-2 py-1.5 text-sm text-zinc-400 hover:text-zinc-600"
                  >
                    Quitar
                  </button>
                </div>
                <div className="mt-2 flex justify-between text-sm">
                  <span className="text-zinc-600">
                    Efectivo recibido: <strong>{fmtMoney(cashReceived, currency)}</strong>
                  </span>
                  <span className={change < 0 ? 'text-amber-600' : 'text-emerald-700'}>
                    Cambio: {fmtMoney(Math.max(change, 0), currency)}
                  </span>
                </div>
              </div>
            )}
            {enabled[m] && m === 'nota' && (
              <div className="mt-2 space-y-1 text-sm">
                <p className="text-zinc-600">
                  Se cobra <strong>{fmtMoney(notaAmount, currency)}</strong> sin importar lo consumido.
                </p>
                <p className="text-xs text-zinc-500">
                  El ticket solo imprime el número de folio, sin importes. Cambia el precio en
                  Ajustes → Cobro por nota.
                </p>
                {notaAmount <= 0 && (
                  <p className="text-xs text-amber-600">Configura el precio de la nota en Ajustes.</p>
                )}
              </div>
            )}
            {enabled[m] && m !== 'cash' && m !== 'nota' && (
              <input
                type="number"
                min={0}
                step="0.01"
                placeholder="Monto"
                value={m === 'card' ? (cardAmount || '') : (transferAmount || '')}
                onChange={(e) => {
                  const v = Number(e.target.value)
                  const amount = Number.isFinite(v) && v > 0 ? v : 0
                  if (m === 'card') setCardAmount(amount)
                  else setTransferAmount(amount)
                }}
                className="mt-2 w-full rounded-lg border border-zinc-200 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              />
            )}
          </div>
        ))}
      </div>

      <button
        onClick={() => onConfirm(summary, enabled.nota ? 0 : cashReceived)}
        disabled={!canConfirm || summary.length === 0}
        className="pos-pay mt-4"
      >
        {enabled.nota
          ? `Cobrar nota ${fmtMoney(notaAmount, currency)}`
          : enabled.cash && remaining > 0
            ? `Cobrar ${fmtMoney(Math.max(remaining, 0), currency)}`
            : 'Confirmar pago'}
      </button>
      {enabled.cash && remaining <= -0.005 && (
        <p className="mt-2 text-center text-xs text-amber-600">
          Los métodos exactos cubren más del total; revisa los montos.
        </p>
      )}
      <button onClick={onCancel} className="mt-2 w-full rounded-lg py-2 text-sm font-medium text-zinc-500 hover:bg-zinc-100">
        Cancelar
      </button>
    </Modal>
  )
}