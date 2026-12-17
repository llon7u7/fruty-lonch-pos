import { useEffect, useState } from 'react'
import { apiGet, apiPost } from '../../shared/api'
import { cajaDeEsteEquipo } from '../../shared/caja'
import { fmtDate, fmtMoney, todayISO } from '../../shared/format'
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
  dollarSales: number
  dollarUsd: number
  dollarChange: number
  notaSummary: Array<{ label: string; count: number; total: number }>
  cashSales: number
  supplierPayments: Array<{ id: number; supplier_name: string; method: string; amount: number; concept: string }>
  cashOut: number
  expectedCash: number
  declaredCash: number | null
  variance: number | null
}

interface EmployeeIncident {
  id: number
  shift_id: number
  work_date: string
  employee_name: string
  work_shift: string
  incident: string
  medical_expenses: number
  vacation: boolean
  comments: string
  created_at: string
}

interface EmployeeIncidentPeriod {
  id: number
  start_date: string
  end_date: string
}

interface CurrentEmployeeIncidentPeriod {
  period: EmployeeIncidentPeriod
  incidents: EmployeeIncident[]
}

const WORK_SHIFTS = ['Turno 1', 'Turno 2', 'Turno 3'] as const
const INCIDENT_TYPES = ['Falta', 'Regresó', 'Retardo', 'Permiso', 'Incapacidad', 'Otra incidencia'] as const

function dateLabel(iso: string): string {
  return new Date(`${iso}T00:00:00`).toLocaleDateString('es-MX', { day: 'numeric', month: 'long', year: 'numeric' })
}

export default function ShiftScreen({ onNotice }: { onNotice: (message: string) => void }): React.JSX.Element {
  const [openShift, setOpenShift] = useState<Shift | null>(null)
  const [history, setHistory] = useState<Shift[]>([])
  const [incidents, setIncidents] = useState<EmployeeIncident[]>([])
  const [incidentPeriod, setIncidentPeriod] = useState<EmployeeIncidentPeriod | null>(null)
  const [cashier, setCashier] = useState(() => cajaDeEsteEquipo())
  const [openingCash, setOpeningCash] = useState('0')
  const [declaredCash, setDeclaredCash] = useState('')
  const [incidentDate, setIncidentDate] = useState(todayISO())
  const [employeeName, setEmployeeName] = useState('')
  const [workShift, setWorkShift] = useState('')
  const [incident, setIncident] = useState('')
  const [medicalExpenses, setMedicalExpenses] = useState('0')
  const [vacation, setVacation] = useState(false)
  const [comments, setComments] = useState('')
  const [cut, setCut] = useState<CashCut | null>(null)
  const [busy, setBusy] = useState(false)
  const [savingIncident, setSavingIncident] = useState(false)
  const [exportingIncidents, setExportingIncidents] = useState(false)
  const [closeModal, setCloseModal] = useState(false)

  const load = async (): Promise<void> => {
    const [current, shifts, periodData] = await Promise.all([
      apiGet<Shift | null>('/api/shifts/open'),
      apiGet<Shift[]>('/api/shifts'),
      apiGet<CurrentEmployeeIncidentPeriod>('/api/employee-incidents/current')
    ])
    setOpenShift(current)
    setHistory(shifts)
    setIncidentPeriod(periodData.period)
    setIncidents(periodData.incidents)
    setIncidentDate((currentDate) => {
      if (currentDate < periodData.period.start_date) return periodData.period.start_date
      if (currentDate > periodData.period.end_date) return periodData.period.end_date
      return currentDate
    })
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

  const saveIncident = async (event: React.FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault()
    if (!openShift || !incidentPeriod) return
    setSavingIncident(true)
    try {
      await apiPost('/api/employee-incidents', {
        date: incidentDate,
        employee_name: employeeName,
        work_shift: workShift,
        incident,
        medical_expenses: Number(medicalExpenses),
        vacation,
        comments
      })
      setEmployeeName('')
      setWorkShift('')
      setIncident('')
      setMedicalExpenses('0')
      setVacation(false)
      setComments('')
      try {
        await load()
        onNotice('Incidencia guardada')
      } catch (err) {
        const detail = err instanceof Error ? err.message : 'error desconocido'
        onNotice(`Incidencia guardada, pero no se pudo actualizar la lista: ${detail}`)
      }
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'No se pudo guardar la incidencia')
    } finally {
      setSavingIncident(false)
    }
  }

  const exportIncidents = async (): Promise<void> => {
    if (!incidentPeriod || todayISO() < incidentPeriod.end_date) return
    setExportingIncidents(true)
    let downloadStarted = false
    try {
      const headers = [
        'Fecha',
        'Nombre del empleado',
        'Turno laboral',
        'Falta o incidencia',
        'Gastos médicos (MXN)',
        'Vacaciones',
        'Comentarios'
      ]
      const rows = incidents.map((entry) => [
        entry.work_date,
        entry.employee_name,
        entry.work_shift,
        entry.incident,
        entry.medical_expenses,
        entry.vacation ? 'Sí' : 'No',
        entry.comments
      ])
      const csvCell = (value: string | number): string => {
        const text = String(value)
        const safeText = typeof value === 'string' && /^[\u0000-\u0020]*[=+\-@]/.test(text) ? `'${text}` : text
        return `"${safeText.replace(/"/g, '""')}"`
      }
      const csv = `\uFEFF${[headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n')}`
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
      const link = document.createElement('a')
      link.href = url
      link.download = `incidencias-${incidentPeriod.start_date}-a-${incidentPeriod.end_date}.csv`
      document.body.appendChild(link)
      link.click()
      downloadStarted = true
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)

      const nextPeriod = await apiPost<EmployeeIncidentPeriod>('/api/employee-incidents/export', {
        period_id: incidentPeriod.id,
        incident_count: incidents.length,
        last_incident_id: incidents.reduce((lastId, entry) => Math.max(lastId, entry.id), 0) || null
      })
      setIncidentPeriod(nextPeriod)
      setIncidents([])
      setIncidentDate(nextPeriod.start_date)
      onNotice(`Periodo ${dateLabel(incidentPeriod.start_date)} al ${dateLabel(incidentPeriod.end_date)} exportado. Inició el siguiente.`)
    } catch (err) {
      const detail = err instanceof Error ? err.message : 'error desconocido'
      onNotice(downloadStarted ? `El archivo se descargó, pero no se pudo reiniciar el periodo: ${detail}` : `No se pudieron exportar las incidencias: ${detail}`)
    } finally {
      setExportingIncidents(false)
    }
  }

  const canExportIncidents = incidentPeriod !== null && todayISO() >= incidentPeriod.end_date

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
            {cut && <>
              <div className="mt-6 grid gap-3 sm:grid-cols-3 lg:grid-cols-4"><Metric label="Efectivo inicial" value={openShift.opening_cash} tone={0} /><Metric label="Efectivo en ventas" value={cut.cashSales} tone={1} /><Metric label={`Dólares (US$${cut.dollarUsd.toFixed(2)}) · MXN`} value={cut.dollarSales} tone={1} /><Metric label="Cambio de dólares (MXN)" value={cut.dollarChange} tone={2} /><Metric label="Pagos a proveedores" value={cut.cashOut} tone={2} /><Metric label="Efectivo esperado" value={cut.expectedCash} tone={0} /><Metric label="Tarjeta" value={cut.byMethod.find((p) => p.method === 'card')?.total ?? 0} tone={1} /><Metric label="Transferencia" value={cut.byMethod.find((p) => p.method === 'transfer')?.total ?? 0} tone={0} /><Metric label="Nota (comedor)" value={cut.byMethod.find((p) => p.method === 'nota')?.total ?? 0} tone={2} /></div>
              {cut.notaSummary.length > 0 && (
                <div className="mt-5 border-t border-zinc-100 pt-4">
                  <h3 className="mb-2 text-sm font-bold text-zinc-700">Boletos por comedor</h3>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="border-b text-xs uppercase text-zinc-500">
                        <tr><th className="pb-2">Comedor / referencia</th><th className="pb-2 text-right">Boletos</th><th className="pb-2 text-right">Total</th></tr>
                      </thead>
                      <tbody>
                        {cut.notaSummary.map((entry) => (
                          <tr key={entry.label} className="border-b border-zinc-100">
                            <td className="py-2 font-semibold">{entry.label}</td>
                            <td className="py-2 text-right">{entry.count}</td>
                            <td className="py-2 text-right">{fmtMoney(entry.total)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </>}
          </section>
        )}
        <section className="pos-card has-tag" data-tone="2">
          <span className="pos-tag">Incidencias de personal</span>
          {incidentPeriod && <p className="mb-2 text-sm font-semibold text-zinc-700">Periodo de nómina: {dateLabel(incidentPeriod.start_date)} al {dateLabel(incidentPeriod.end_date)} (martes a lunes).</p>}
          {incidentPeriod && !canExportIncidents && <p className="mb-3 text-sm text-zinc-500">Podrás exportar y reiniciar este periodo el lunes o martes.</p>}
          <p className="mb-4 text-sm text-zinc-500">Registra faltas, regresos y otras incidencias del personal. Los registros quedan guardados con el turno de caja activo.</p>
          {openShift ? (
            <form onSubmit={(event) => void saveIncident(event)} className="grid gap-4 md:grid-cols-2">
              <label className="text-sm font-semibold text-zinc-700">Fecha<input required type="date" min={incidentPeriod?.start_date} max={incidentPeriod?.end_date} value={incidentDate} onChange={(e) => setIncidentDate(e.target.value)} className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 font-normal" /></label>
              <label className="text-sm font-semibold text-zinc-700">Nombre del empleado<input required maxLength={120} value={employeeName} onChange={(e) => setEmployeeName(e.target.value)} className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 font-normal" placeholder="Nombre completo" /></label>
              <label className="text-sm font-semibold text-zinc-700">Turno laboral<select required value={workShift} onChange={(e) => setWorkShift(e.target.value)} className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 font-normal"><option value="">Selecciona un turno</option>{WORK_SHIFTS.map((option) => <option key={option} value={option}>{option}</option>)}</select></label>
              <label className="text-sm font-semibold text-zinc-700">Falta o incidencia<select required value={incident} onChange={(e) => setIncident(e.target.value)} className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 font-normal"><option value="">Selecciona una opción</option>{INCIDENT_TYPES.map((option) => <option key={option} value={option}>{option}</option>)}</select></label>
              <label className="text-sm font-semibold text-zinc-700">Gastos médicos (MXN)<input type="number" min="0" step="0.01" value={medicalExpenses} onChange={(e) => setMedicalExpenses(e.target.value)} className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 font-normal" /></label>
              <label className="flex cursor-pointer items-center gap-2 self-end pb-2 text-sm font-semibold text-zinc-700"><input type="checkbox" checked={vacation} onChange={(e) => setVacation(e.target.checked)} className="h-4 w-4 accent-emerald-800" />Vacaciones</label>
              <label className="text-sm font-semibold text-zinc-700 md:col-span-2">Comentarios<textarea maxLength={1000} value={comments} onChange={(e) => setComments(e.target.value)} rows={2} className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 font-normal" /></label>
              <div className="md:col-span-2"><button type="submit" disabled={savingIncident || exportingIncidents} className="rounded-lg bg-emerald-800 px-4 py-2 font-bold text-white hover:bg-emerald-700 disabled:opacity-40">{savingIncident ? 'Guardando…' : 'Guardar incidencia'}</button></div>
            </form>
          ) : <p className="rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900">Abre un turno de caja para registrar incidencias.</p>}
          <div className="mt-6 border-t border-zinc-100 pt-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-sm font-bold text-zinc-700">Incidencias del periodo</h3>
              <button type="button" onClick={() => void exportIncidents()} disabled={exportingIncidents || savingIncident || !canExportIncidents} title={canExportIncidents ? 'Exporta y archiva el periodo semanal' : 'Disponible el lunes o martes'} className="rounded-lg border border-emerald-800 px-4 py-2 text-sm font-bold text-emerald-800 hover:bg-emerald-50 disabled:opacity-40">{exportingIncidents ? 'Exportando…' : 'Exportar semana a Excel'}</button>
            </div>
            {incidents.length === 0 ? <p className="text-sm text-zinc-500">Aún no hay incidencias registradas.</p> : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-left text-sm">
                  <thead className="border-b text-xs uppercase text-zinc-500"><tr><th className="pb-2">Fecha</th><th className="pb-2">Empleado</th><th className="pb-2">Turno</th><th className="pb-2">Falta o incidencia</th><th className="pb-2 text-right">Gasto médico</th><th className="pb-2">Vacaciones</th><th className="pb-2">Comentarios</th></tr></thead>
                  <tbody>{incidents.map((entry) => <tr key={entry.id} className="border-b border-zinc-100 align-top"><td className="py-2 pr-3">{fmtDate(entry.work_date)}</td><td className="py-2 pr-3 font-semibold">{entry.employee_name}</td><td className="py-2 pr-3">{entry.work_shift}</td><td className="py-2 pr-3">{entry.incident}</td><td className="py-2 pr-3 text-right">{fmtMoney(entry.medical_expenses)}</td><td className="py-2 pr-3">{entry.vacation ? 'Sí' : 'No'}</td><td className="py-2">{entry.comments || '—'}</td></tr>)}</tbody>
                </table>
              </div>
            )}
          </div>
        </section>
        <section className="pos-card has-tag" data-tone="2"><span className="pos-tag">Historial de turnos</span><div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="border-b text-xs uppercase text-zinc-500"><tr><th className="pb-2">Abrió</th><th className="pb-2">Apertura</th><th className="pb-2">Cierre</th><th className="pb-2 text-right">Declarado</th></tr></thead><tbody>{history.map((shift) => <tr key={shift.id} className="border-b border-zinc-100"><td className="py-3 font-semibold">{shift.cashier_name}</td><td>{new Date(shift.opened_at).toLocaleString('es-MX')}</td><td>{shift.closed_at ? new Date(shift.closed_at).toLocaleString('es-MX') : 'Abierto'}</td><td className="text-right">{shift.closing_declared === null ? '—' : fmtMoney(shift.closing_declared)}</td></tr>)}</tbody></table></div></section>
      </div>
      {closeModal && <Modal title="Cerrar turno" onClose={() => setCloseModal(false)} tone="red"><p className="text-sm text-zinc-600">Efectivo inicial: <strong>{fmtMoney(openShift?.opening_cash ?? 0)}</strong> · ventas en efectivo: <strong>{fmtMoney(cut?.cashSales ?? 0)}</strong> · dólares (US${(cut?.dollarUsd ?? 0).toFixed(2)}): <strong>{fmtMoney(cut?.dollarSales ?? 0)}</strong> · cambio de dólares: <strong>{fmtMoney(cut?.dollarChange ?? 0)}</strong> · a proveedores: <strong>-{fmtMoney(cut?.cashOut ?? 0)}</strong></p><p className="mt-1 text-sm text-zinc-600">Efectivo esperado: <strong>{fmtMoney(cut?.expectedCash ?? 0)}</strong></p><label className="mt-4 block text-sm font-semibold text-zinc-700">Efectivo contado<input autoFocus type="number" min="0" step="0.01" value={declaredCash} onChange={(e) => setDeclaredCash(e.target.value)} className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2" /></label><div className="mt-5 flex justify-end gap-2"><button type="button" onClick={() => setCloseModal(false)} className="rounded-lg px-4 py-2 text-sm text-zinc-600">Cancelar</button><button type="button" onClick={() => void close()} disabled={busy || declaredCash === ''} className="rounded-lg bg-red-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-40">Cerrar turno</button></div></Modal>}
    </div>
  )
}

function Metric({ label, value, tone = 0 }: { label: string; value: number; tone?: number }): React.JSX.Element {
  return <div className="pos-metric pos-metric--sm" data-tone={tone}><div className="pos-metric-label">{label}</div><div className="pos-metric-value">{fmtMoney(value)}</div></div>
}