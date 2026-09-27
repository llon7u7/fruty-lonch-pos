import { useEffect, useState } from 'react'
import { apiGet, apiPost } from '../../shared/api'
import { cajaDeEsteEquipo } from '../../shared/caja'
import { fmtMoney } from '../../shared/format'
import Modal from '../components/Modal'

interface Shift {
  id: number
  opened_at: string
  closed_at: string | null
  cashier_name: string
  opening_cash: number
  closing_declared: number | null
  status: 'open' | 'closed'
}

interface CashCut {
  shift: Shift
  byMethod: Array<{ method: string; total: number }>
  cashSales: number
  supplierPayments: Array<{ id: number; supplier_name: string; method: string; amount: number; concept: string }>
  cashOut: number
  expectedCash: number
  declaredCash: number | null
  variance: number | null
}

export default function ShiftScreen({ onNotice }: { onNotice: (message: string) => void }): React.JSX.Element {
  const [openShift, setOpenShift] = useState<Shift | null>(null)
  const [history, setHistory] = useState<Shift[]>([])
  const [cashier, setCashier] = useState(() => cajaDeEsteEquipo())
  const [openingCash, setOpeningCash] = useState('0')
  const [declaredCash, setDeclaredCash] = useState('')
  const [cut, setCut] = useState<CashCut | null>(null)
  const [busy, setBusy] = useState(false)
  const [closeModal, setCloseModal] = useState(false)

  const load = async (): Promise<void> => {
    const [current, shifts] = await Promise.all([
      apiGet<Shift | null>('/api/shifts/open'),
      apiGet<Shift[]>('/api/shifts')
    ])
    setOpenShift(current)
    setHistory(shifts)
    if (current) {
      const next = await apiGet<CashCut>(`/api/reports/cash-cut?shift_id=${current.id}`)
      setCut(next)
    } else {
      setCut(null)
    }
  }

  useEffect(() => { load().catch(() => onNotice('No se pudieron cargar los turnos')) }, [onNotice])

  const open = async (): Promise<void> => {
    setBusy(true)
    try {
      await apiPost('/api/shifts/open', { cashier_name: cashier, opening_cash: Number(openingCash) })
      setCashier(cajaDeEsteEquipo())
      setOpeningCash('0')
      onNotice('Turno abierto')
      await load()
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'No se pudo abrir el turno')
    } finally { setBusy(false) }
  }

  const close = async (): Promise<void> => {
    if (!openShift) return
    setBusy(true)
    try {
      await apiPost(`/api/shifts/${openShift.id}/close`, { closing_declared: Number(declaredCash) })
      setCloseModal(false)
      setDeclaredCash('')
      onNotice('Turno cerrado')
      await load()
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'No se pudo cerrar el turno')
    } finally { setBusy(false) }
  }

  const printCut = async (shiftId: number): Promise<void> => {
    try {
      const result = await apiPost<{ ok: boolean; message: string }>(`/api/shifts/${shiftId}/print`)
      onNotice(result.message)
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'No se pudo imprimir el corte')
    }
  }

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="mx-auto max-w-5xl space-y-8">
        <div>
          <h2 className="pos-title">Turnos y corte de caja</h2>
          <p className="mt-1 text-sm text-zinc-500">Abre el turno antes de cobrar y ciérralo contando el efectivo de la caja.</p>
        </div>
        {!openShift ? (
          <section className="pos-card has-tag" data-tone="0">
            <span className="pos-tag">Abrir turno</span>
            <div className="grid gap-4 md:grid-cols-3">
              <label className="text-sm font-semibold text-zinc-700">Quién abre el turno<input value={cashier} onChange={(e) => setCashier(e.target.value)} className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 font-normal" placeholder={cajaDeEsteEquipo() || 'Ej. Ana'} /></label>
              <label className="text-sm font-semibold text-zinc-700">Efectivo inicial<input type="number" min="0" step="0.01" value={openingCash} onChange={(e) => setOpeningCash(e.target.value)} className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 font-normal" /></label>
              <button type="button" onClick={() => void open()} disabled={busy || !cashier.trim()} className="self-end rounded-lg bg-emerald-800 px-4 py-2 font-bold text-white hover:bg-emerald-700 disabled:opacity-40">Abrir turno</button>
            </div>
          </section>
        ) : (
          <section className="pos-card has-tag" data-tone="0">
            <span className="pos-tag">Turno abierto</span>
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div><h3 className="pos-name">{openShift.cashier_name}</h3><p className="text-sm text-zinc-500">Inicio: {new Date(openShift.opened_at).toLocaleString('es-MX')}</p></div>
              <div className="flex gap-2"><button type="button" onClick={() => void printCut(openShift.id)} className="rounded-lg border border-emerald-800 px-4 py-2 font-bold text-emerald-800 hover:bg-emerald-50">Imprimir corte</button><button type="button" onClick={() => setCloseModal(true)} className="rounded-lg bg-red-600 px-4 py-2 font-bold text-white hover:bg-red-500">Cerrar turno</button></div>
            </div>
            {cut && <div className="mt-6 grid gap-3 sm:grid-cols-3 lg:grid-cols-7"><Metric label="Efectivo inicial" value={openShift.opening_cash} tone={0} /><Metric label="Efectivo en ventas" value={cut.cashSales} tone={1} /><Metric label="Pagos a proveedores" value={cut.cashOut} tone={2} /><Metric label="Efectivo esperado" value={cut.expectedCash} tone={0} /><Metric label="Tarjeta" value={cut.byMethod.find((p) => p.method === 'card')?.total ?? 0} tone={1} /><Metric label="Transferencia" value={cut.byMethod.find((p) => p.method === 'transfer')?.total ?? 0} tone={0} /><Metric label="Nota (comedor)" value={cut.byMethod.find((p) => p.method === 'nota')?.total ?? 0} tone={2} /></div>}
          </section>
        )}
        <section className="pos-card has-tag" data-tone="2"><span className="pos-tag">Historial de turnos</span><div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="border-b text-xs uppercase text-zinc-500"><tr><th className="pb-2">Abrió</th><th className="pb-2">Apertura</th><th className="pb-2">Cierre</th><th className="pb-2 text-right">Declarado</th></tr></thead><tbody>{history.map((shift) => <tr key={shift.id} className="border-b border-zinc-100"><td className="py-3 font-semibold">{shift.cashier_name}</td><td>{new Date(shift.opened_at).toLocaleString('es-MX')}</td><td>{shift.closed_at ? new Date(shift.closed_at).toLocaleString('es-MX') : 'Abierto'}</td><td className="text-right">{shift.closing_declared === null ? '—' : fmtMoney(shift.closing_declared)}</td></tr>)}</tbody></table></div></section>
      </div>
      {closeModal && <Modal title="Cerrar turno" onClose={() => setCloseModal(false)} tone="red"><p className="text-sm text-zinc-600">Efectivo inicial: <strong>{fmtMoney(openShift?.opening_cash ?? 0)}</strong> · en ventas: <strong>{fmtMoney(cut?.cashSales ?? 0)}</strong> · a proveedores: <strong>-{fmtMoney(cut?.cashOut ?? 0)}</strong></p><p className="mt-1 text-sm text-zinc-600">Efectivo esperado: <strong>{fmtMoney(cut?.expectedCash ?? 0)}</strong></p><label className="mt-4 block text-sm font-semibold text-zinc-700">Efectivo contado<input autoFocus type="number" min="0" step="0.01" value={declaredCash} onChange={(e) => setDeclaredCash(e.target.value)} className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2" /></label><div className="mt-5 flex justify-end gap-2"><button type="button" onClick={() => setCloseModal(false)} className="rounded-lg px-4 py-2 text-sm text-zinc-600">Cancelar</button><button type="button" onClick={() => void close()} disabled={busy || declaredCash === ''} className="rounded-lg bg-red-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-40">Cerrar turno</button></div></Modal>}
    </div>
  )
}

function Metric({ label, value, tone = 0 }: { label: string; value: number; tone?: number }): React.JSX.Element {
  return <div className="pos-metric pos-metric--sm" data-tone={tone}><div className="pos-metric-label">{label}</div><div className="pos-metric-value">{fmtMoney(value)}</div></div>
}