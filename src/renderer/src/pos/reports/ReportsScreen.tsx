import { useEffect, useState } from 'react'
import { apiGet } from '../../shared/api'
import { fmtMoney, todayISO } from '../../shared/format'

interface Report {
  from: string
  to: string
  totals: { orders: number; subtotal: number; iva: number; total: number }
  byMethod: Array<{ method: string; total: number; orders: number }>
  byProduct: Array<{ product_name: string; qty: number; total: number }>
  byShift: Array<{ cashier_name: string; orders: number; total: number }>
  suppliers: {
    total: number
    cash: number
    byMethod: Array<{ method: string; total: number; payments: number }>
    bySupplier: Array<{ name: string; payments: number; total: number }>
  }
}

const methodName: Record<string, string> = { cash: 'Efectivo', card: 'Tarjeta', transfer: 'Transferencia', nota: 'Nota (comedor)', dollar: 'Dólares convertidos a MXN' }

export default function ReportsScreen({ onNotice }: { onNotice: (message: string) => void }): React.JSX.Element {
  const [from, setFrom] = useState(todayISO())
  const [to, setTo] = useState(todayISO())
  const [report, setReport] = useState<Report | null>(null)

  const load = (): void => {
    apiGet<Report>(`/api/reports/summary?from=${from}&to=${to}`)
      .then(setReport)
      .catch((err) => onNotice(err instanceof Error ? err.message : 'No se pudo cargar el reporte'))
  }

  useEffect(load, [])

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="mx-auto max-w-6xl space-y-8">
        <div className="flex flex-wrap items-end justify-between gap-4"><div><h2 className="pos-title">Reportes de ventas</h2><p className="mt-1 text-sm text-zinc-500">Consulta ventas cobradas y pagos a proveedores por fecha, método, producto y turno.</p></div><div className="flex items-end gap-2"><label className="text-xs font-bold text-zinc-500">Desde<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="mt-1 block rounded-lg border border-zinc-300 px-3 py-2 text-sm font-normal" /></label><label className="text-xs font-bold text-zinc-500">Hasta<input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="mt-1 block rounded-lg border border-zinc-300 px-3 py-2 text-sm font-normal" /></label><button type="button" onClick={load} className="rounded-lg bg-emerald-800 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-700">Consultar</button></div></div>
        {report && <>
          <div className="grid gap-3 sm:grid-cols-4"><Metric label="Pedidos" value={String(report.totals.orders)} tone={0} /><Metric label="Subtotal" value={fmtMoney(report.totals.subtotal)} tone={2} /><Metric label="IVA" value={fmtMoney(report.totals.iva)} tone={1} /><Metric label="Total vendido" value={fmtMoney(report.totals.total)} tone={0} /></div>
          <div className="grid gap-6 lg:grid-cols-2"><Panel title="Por método de pago" tone={0}><Rows rows={report.byMethod.map((row) => ({ label: methodName[row.method] ?? row.method, detail: `${row.orders} pedidos`, value: fmtMoney(row.total) }))} /></Panel><Panel title="Por turno" tone={1}><Rows rows={report.byShift.map((row) => ({ label: row.cashier_name, detail: `${row.orders} pedidos`, value: fmtMoney(row.total) }))} /></Panel></div>
          <div className="grid gap-6 lg:grid-cols-2">
            <Panel title="Pagos a proveedores" tone={2}>
              <div className="mb-4 grid gap-3 sm:grid-cols-2"><Metric label="Total pagado" value={fmtMoney(report.suppliers.total)} tone={2} /><Metric label="En efectivo" value={fmtMoney(report.suppliers.cash)} tone={0} /></div>
              <Rows rows={report.suppliers.bySupplier.map((row) => ({ label: row.name, detail: `${row.payments} pago(s)`, value: fmtMoney(row.total) }))} />
            </Panel>
            <Panel title="Proveedores por método" tone={1}><Rows rows={report.suppliers.byMethod.map((row) => ({ label: methodName[row.method] ?? row.method, detail: `${row.payments} pago(s)`, value: fmtMoney(row.total) }))} /></Panel>
          </div>
          <Panel title="Por producto" tone={2}><div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="border-b text-xs uppercase text-zinc-500"><tr><th className="pb-2">Producto</th><th className="pb-2">Cantidad</th><th className="pb-2 text-right">Total</th></tr></thead><tbody>{report.byProduct.map((row) => <tr key={row.product_name} className="border-b border-zinc-100"><td className="py-3 font-semibold">{row.product_name}</td><td>{row.qty}</td><td className="text-right font-bold">{fmtMoney(row.total)}</td></tr>)}</tbody></table></div></Panel>
        </>}
      </div>
    </div>
  )
}

function Metric({ label, value, tone = 0 }: { label: string; value: string; tone?: number }): React.JSX.Element { return <div className="pos-metric" data-tone={tone}><div className="pos-metric-label">{label}</div><div className="pos-metric-value">{value}</div></div> }
function Panel({ title, tone = 0, children }: { title: string; tone?: number; children: React.ReactNode }): React.JSX.Element { return <section className="pos-card has-tag" data-tone={tone}><span className="pos-tag">{title}</span>{children}</section> }
function Rows({ rows }: { rows: Array<{ label: string; detail: string; value: string }> }): React.JSX.Element { return <div className="space-y-3">{rows.length === 0 && <p className="text-sm text-zinc-400">Sin ventas en el período.</p>}{rows.map((row) => <div key={row.label} className="flex items-center justify-between border-b border-zinc-100 pb-3"><div><div className="font-semibold text-zinc-800">{row.label}</div><div className="text-xs text-zinc-500">{row.detail}</div></div><div className="pos-num">{row.value}</div></div>)}</div> }