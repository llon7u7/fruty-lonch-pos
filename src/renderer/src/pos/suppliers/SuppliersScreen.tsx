import { useEffect, useState } from 'react'
import { apiDelete, apiGet, apiPost, apiPut } from '../../shared/api'
import { fmtDateTime, fmtMoney } from '../../shared/format'
import Modal from '../components/Modal'

interface Supplier {
  id: number
  name: string
  contact: string
  notes: string
  is_active: boolean
  created_at: string
  paid_total: number
  payments_count: number
  last_payment_at: string | null
  paid_in_shift: number
}

interface SupplierPayment {
  id: number
  amount: number
  method: string
  concept: string
  created_at: string
  shift_id: number
}

interface Shift {
  id: number
  cashier_name: string
  opening_cash: number
}

interface CashCut {
  cashSales: number
  cashOut: number
  expectedCash: number
}

const METHODS = [
  { value: 'cash', label: 'Efectivo' },
  { value: 'card', label: 'Tarjeta' },
  { value: 'transfer', label: 'Transferencia' }
] as const

const METHOD_LABEL: Record<string, string> = { cash: 'Efectivo', card: 'Tarjeta', transfer: 'Transferencia' }

type ModalState = { kind: 'new' } | { kind: 'edit'; supplier: Supplier } | { kind: 'pay'; supplier: Supplier } | { kind: 'history'; supplier: Supplier } | null

export default function SuppliersScreen({ onNotice }: { onNotice: (message: string) => void }): React.JSX.Element {
  const [suppliers, setSuppliers] = useState<Supplier[]>([])
  const [shift, setShift] = useState<Shift | null>(null)
  const [cut, setCut] = useState<CashCut | null>(null)
  const [modal, setModal] = useState<ModalState>(null)
  const [name, setName] = useState('')
  const [contact, setContact] = useState('')
  const [notes, setNotes] = useState('')
  const [amount, setAmount] = useState('')
  const [method, setMethod] = useState<string>('cash')
  const [concept, setConcept] = useState('')
  const [history, setHistory] = useState<SupplierPayment[]>([])
  const [busy, setBusy] = useState(false)
  const [showInactive, setShowInactive] = useState(false)

  const load = async (): Promise<void> => {
    const open = await apiGet<Shift | null>('/api/shifts/open')
    setShift(open)
    if (open) {
      const [list, next] = await Promise.all([
        apiGet<Supplier[]>(`/api/suppliers?all=1&shift_id=${open.id}`),
        apiGet<CashCut>(`/api/reports/cash-cut?shift_id=${open.id}`)
      ])
      setSuppliers(list)
      setCut(next)
    } else {
      setSuppliers(await apiGet<Supplier[]>('/api/suppliers?all=1'))
      setCut(null)
    }
  }

  useEffect(() => {
    load().catch(() => onNotice('No se pudieron cargar los proveedores'))
  }, [onNotice])

  const reset = (): void => {
    setName('')
    setContact('')
    setNotes('')
    setAmount('')
    setConcept('')
    setMethod('cash')
  }

  const openPay = (supplier: Supplier): void => {
    reset()
    setModal({ kind: 'pay', supplier })
  }

  const openEdit = (supplier: Supplier): void => {
    reset()
    setName(supplier.name)
    setContact(supplier.contact)
    setNotes(supplier.notes)
    setModal({ kind: 'edit', supplier })
  }

  const save = async (): Promise<void> => {
    if (!modal) return
    setBusy(true)
    try {
      if (modal.kind === 'new') {
        await apiPost('/api/suppliers', { name, contact, notes })
        onNotice(`Proveedor ${name} agregado`)
      } else if (modal.kind === 'edit') {
        await apiPut(`/api/suppliers/${modal.supplier.id}`, { name, contact, notes })
        onNotice('Proveedor actualizado')
      } else if (modal.kind === 'pay') {
        const payment = await apiPost<{ id: number; amount: number }>(`/api/suppliers/${modal.supplier.id}/pay`, {
          amount: Number(amount),
          method,
          concept
        })
        const what = method === 'cash' ? 'en efectivo' : method === 'card' ? 'con tarjeta' : 'con transferencia'
        onNotice(`Pago de ${fmtMoney(payment.amount)} a ${modal.supplier.name} ${what}`)
      }
      setModal(null)
      reset()
      await load()
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'No se pudo guardar')
    } finally {
      setBusy(false)
    }
  }

  const toggleActive = async (supplier: Supplier): Promise<void> => {
    try {
      await apiPut(`/api/suppliers/${supplier.id}`, { is_active: !supplier.is_active })
      onNotice(supplier.is_active ? `${supplier.name} dado de baja` : `${supplier.name} reactivado`)
      await load()
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'No se pudo actualizar')
    }
  }

  const remove = async (supplier: Supplier): Promise<void> => {
    try {
      await apiDelete(`/api/suppliers/${supplier.id}`)
      onNotice(`${supplier.name} eliminado`)
      setModal(null)
      await load()
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'No se pudo eliminar')
    }
  }

  const undoPayment = async (payment: SupplierPayment): Promise<void> => {
    try {
      await apiDelete(`/api/supplier-payments/${payment.id}`)
      onNotice('Pago deshecho')
      await load()
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'No se pudo deshacer')
    }
  }

  const openHistory = async (supplier: Supplier): Promise<void> => {
    setModal({ kind: 'history', supplier })
    try {
      setHistory(await apiGet<SupplierPayment[]>(`/api/suppliers/${supplier.id}/payments`))
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'No se pudo cargar el historial')
    }
  }

  const visible = suppliers.filter((s) => showInactive || s.is_active)
  const amountValue = Number(amount) || 0
  const projected = cut ? cut.expectedCash - (method === 'cash' ? amountValue : 0) : 0

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="pos-title">Proveedores</h2>
            <p className="mt-1 text-sm text-zinc-500">Registra a quién le compras y los pagos que haces. Los pagos en efectivo salen de la caja y se descuentan en el corte.</p>
          </div>
          <button type="button" onClick={() => { reset(); setModal({ kind: 'new' }) }} className="rounded-lg bg-emerald-800 px-4 py-2 font-bold text-white hover:bg-emerald-700">+ Nuevo proveedor</button>
        </div>

        {shift && cut ? (
          <div className="grid gap-3 sm:grid-cols-4">
            <div className="pos-metric pos-metric--sm" data-tone="0"><div className="pos-metric-label">Turno de {shift.cashier_name}</div><div className="pos-metric-value">{fmtMoney(shift.opening_cash)}</div><div className="pos-metric-hint">efectivo inicial</div></div>
            <div className="pos-metric pos-metric--sm" data-tone="1"><div className="pos-metric-label">Ventas en efectivo</div><div className="pos-metric-value">{fmtMoney(cut.cashSales)}</div></div>
            <div className="pos-metric pos-metric--sm" data-tone="2"><div className="pos-metric-label">Pagado a proveedores</div><div className="pos-metric-value">{fmtMoney(cut.cashOut)}</div><div className="pos-metric-hint">en efectivo</div></div>
            <div className="pos-metric pos-metric--sm" data-tone="0"><div className="pos-metric-label">Efectivo esperado</div><div className="pos-metric-value">{fmtMoney(cut.expectedCash)}</div></div>
          </div>
        ) : (
          <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm font-semibold text-amber-800">
            No hay turno abierto. Los pagos a proveedores se registran dentro de un turno para que aparezcan en su corte.
          </div>
        )}

        {suppliers.some((s) => !s.is_active) && (
          <label className="flex items-center gap-2 text-sm text-zinc-600">
            <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />
            Mostrar proveedores dados de baja
          </label>
        )}

        {visible.length === 0 ? (
          <div className="pos-card text-center text-sm text-zinc-500">Todavía no hay proveedores. Agrega al primero (Sabritas, pan, refrescos…).</div>
        ) : (
          <ul className="grid gap-3 md:grid-cols-2">
            {visible.map((supplier) => (
              <li key={supplier.id} className={`pos-card${supplier.is_active ? '' : ' opacity-60'}`}>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="pos-name">{supplier.name}</h3>
                    {supplier.contact && <p className="text-sm text-zinc-500">{supplier.contact}</p>}
                    {supplier.notes && <p className="text-sm text-zinc-500">{supplier.notes}</p>}
                  </div>
                  {!supplier.is_active && <span className="rounded-full bg-zinc-200 px-2 py-1 text-xs font-bold text-zinc-600">De baja</span>}
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-4 text-sm">
                  <span className="font-semibold text-emerald-800">{fmtMoney(supplier.paid_total)}</span>
                  <span className="text-zinc-500">{supplier.payments_count} pago(s)</span>
                  {supplier.paid_in_shift > 0 && <span className="text-zinc-500">este turno: {fmtMoney(supplier.paid_in_shift)}</span>}
                </div>
                {supplier.last_payment_at && <p className="mt-1 text-xs text-zinc-400">Último pago: {fmtDateTime(supplier.last_payment_at)}</p>}
                <div className="mt-4 flex flex-wrap gap-2">
                  <button type="button" onClick={() => openPay(supplier)} disabled={!supplier.is_active} className="rounded-lg bg-emerald-800 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-40">Pagar</button>
                  <button type="button" onClick={() => void openHistory(supplier)} className="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-semibold text-zinc-700 hover:bg-zinc-50">Historial</button>
                  <button type="button" onClick={() => openEdit(supplier)} className="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-semibold text-zinc-700 hover:bg-zinc-50">Editar</button>
                  <button type="button" onClick={() => void toggleActive(supplier)} className="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-semibold text-zinc-700 hover:bg-zinc-50">
                    {supplier.is_active ? 'Dar de baja' : 'Reactivar'}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {(modal?.kind === 'new' || modal?.kind === 'edit') && (
        <Modal title={modal.kind === 'new' ? 'Nuevo proveedor' : 'Editar proveedor'} onClose={() => setModal(null)}>
          <div className="space-y-3">
            <label className="block text-sm font-semibold text-zinc-700">Nombre
              <input autoFocus value={name} onChange={(e) => setName(e.target.value)} className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 font-normal" placeholder="Ej. Sabritas" />
            </label>
            <label className="block text-sm font-semibold text-zinc-700">Contacto (opcional)
              <input value={contact} onChange={(e) => setContact(e.target.value)} className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 font-normal" placeholder="Teléfono, día de entrega…" />
            </label>
            <label className="block text-sm font-semibold text-zinc-700">Nota (opcional)
              <input value={notes} onChange={(e) => setNotes(e.target.value)} className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 font-normal" placeholder="Ej. paga los martes" />
            </label>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={() => setModal(null)} className="rounded-lg px-4 py-2 text-sm text-zinc-600">Cancelar</button>
              <button type="button" onClick={() => void save()} disabled={busy || !name.trim()} className="rounded-lg bg-emerald-800 px-4 py-2 text-sm font-bold text-white disabled:opacity-40">Guardar</button>
            </div>
            {modal.kind === 'edit' && (
              <div className="border-t border-zinc-200 pt-4">
                <button type="button" onClick={() => void remove(modal.supplier)} className="rounded-lg border border-red-300 px-4 py-2 text-sm font-semibold text-red-700 hover:bg-red-50">Eliminar proveedor</button>
                <p className="mt-1 text-xs text-zinc-500">Solo se puede eliminar si nunca ha recibido un pago.</p>
              </div>
            )}
          </div>
        </Modal>
      )}

      {modal?.kind === 'pay' && (
        <Modal title={`Pagar a ${modal.supplier.name}`} onClose={() => setModal(null)}>
          <div className="space-y-4">
            <label className="block text-sm font-semibold text-zinc-700">Monto
              <input autoFocus type="number" min="0" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-lg font-normal" placeholder="0.00" />
            </label>
            <div>
              <span className="text-sm font-semibold text-zinc-700">¿Cómo se le pagó?</span>
              <div className="mt-2 grid grid-cols-3 gap-2">
                {METHODS.map((m) => (
                  <button key={m.value} type="button" onClick={() => setMethod(m.value)} className={`rounded-lg border px-3 py-3 text-sm font-bold ${method === m.value ? 'border-emerald-700 bg-emerald-50 text-emerald-800' : 'border-zinc-300 text-zinc-600 hover:bg-zinc-50'}`}>
                    {m.label}
                  </button>
                ))}
              </div>
            </div>
            <label className="block text-sm font-semibold text-zinc-700">Concepto (opcional)
              <input value={concept} onChange={(e) => setConcept(e.target.value)} className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 font-normal" placeholder="Ej. papitas y botanas" />
            </label>
            {cut && (
              <p className="rounded-lg bg-zinc-50 p-3 text-sm text-zinc-600">
                Efectivo esperado del turno: <strong>{fmtMoney(cut.expectedCash)}</strong>
                {method === 'cash' ? (
                  <> → después del pago: <strong>{fmtMoney(projected)}</strong></>
                ) : (
                  <> (no afecta la caja, se paga con {METHOD_LABEL[method].toLowerCase()})</>
                )}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setModal(null)} className="rounded-lg px-4 py-2 text-sm text-zinc-600">Cancelar</button>
              <button type="button" onClick={() => void save()} disabled={busy || amountValue <= 0} className="rounded-lg bg-emerald-800 px-4 py-2 text-sm font-bold text-white disabled:opacity-40">Registrar pago</button>
            </div>
          </div>
        </Modal>
      )}

      {modal?.kind === 'history' && (
        <Modal title={`Pagos a ${modal.supplier.name}`} onClose={() => setModal(null)} wide>
          {history.length === 0 ? (
            <p className="text-sm text-zinc-500">Este proveedor todavía no ha recibido pagos.</p>
          ) : (
            <table className="w-full text-left text-sm">
              <thead className="border-b text-xs uppercase text-zinc-500">
                <tr><th className="pb-2">Fecha</th><th className="pb-2">Concepto</th><th className="pb-2">Método</th><th className="pb-2 text-right">Monto</th><th /></tr>
              </thead>
              <tbody>
                {history.map((p) => (
                  <tr key={p.id} className="border-b border-zinc-100">
                    <td className="py-2">{fmtDateTime(p.created_at)}</td>
                    <td className="py-2">{p.concept || '—'}</td>
                    <td className="py-2">{METHOD_LABEL[p.method] ?? p.method}</td>
                    <td className="py-2 text-right font-semibold">{fmtMoney(p.amount)}</td>
                    <td className="py-2 text-right">
                      {shift && p.shift_id === shift.id && (
                        <button type="button" onClick={() => void undoPayment(p)} className="text-xs font-semibold text-red-700 hover:underline">Deshacer</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="mt-3 text-xs text-zinc-500">Solo se puede deshacer un pago mientras el turno siga abierto.</p>
        </Modal>
      )}
    </div>
  )
}
