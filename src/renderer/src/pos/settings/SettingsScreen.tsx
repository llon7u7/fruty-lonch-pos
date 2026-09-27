import { useEffect, useState } from 'react'
import { apiDelete, apiGet, apiPost, apiPut } from '../../shared/api'
import { isAdmin, terminal as terminalActual, setTerminal } from '../../shared/session'
import type { Settings } from '../../shared/types'

interface Terminal {
  id: number
  name: string
  is_active: boolean
}

interface Persona {
  id: number
  name: string
  role: string
  is_active: boolean
}

interface PrinterDraft {
  enabled: boolean
  interface: string
  vendor: string
  widthMM: number
  printerName: string
  ip: string
  port: number
}

const DEFAULT_PRINTER: PrinterDraft = {
  enabled: false,
  interface: 'driver',
  vendor: '3nStar',
  widthMM: 80,
  printerName: 'RPT006S',
  ip: '',
  port: 9100
}

export default function SettingsScreen(props: {
  onNotice: (msg: string) => void
  onOpenCustomizer: () => void
  onCajaChange: (name: string) => void
}): React.JSX.Element {
  const { onNotice, onOpenCustomizer, onCajaChange } = props
  const [draft, setDraft] = useState<PrinterDraft>(DEFAULT_PRINTER)
  const [soundEnabled, setSoundEnabled] = useState(true)
  const [completePin, setCompletePin] = useState('')
  const [notaAmount, setNotaAmount] = useState('80')
  const [legalName, setLegalName] = useState('')
  const [rfc, setRfc] = useState('')
  const [busy, setBusy] = useState<'save' | 'test' | null>(null)
  const [networkInfo, setNetworkInfo] = useState<{ addresses: string[]; port: number } | null>(null)
  const [cajas, setCajas] = useState<Terminal[]>([])
  const [personas, setPersonas] = useState<Persona[]>([])
  const [caja, setCaja] = useState(terminalActual())
  const [nuevaCaja, setNuevaCaja] = useState('')
  const [nuevaPersona, setNuevaPersona] = useState({ name: '', pin: '', role: 'cajero' })
  const [editando, setEditando] = useState<number | null>(null)
  const [editPersona, setEditPersona] = useState({ name: '', pin: '' })

  const cargarCajas = async (): Promise<void> => {
    try {
      setCajas(await apiGet<Terminal[]>('/api/terminals'))
    } catch {
      onNotice('No se pudieron cargar las cajas')
    }
  }

  const cargarPersonas = async (): Promise<void> => {
    try {
      setPersonas(await apiGet<Persona[]>('/api/users'))
    } catch {
      onNotice('No se pudo cargar el personal')
    }
  }

  const elegirCaja = (name: string): void => {
    setCaja(name)
    setTerminal(name)
    onCajaChange(name)
  }

  const loadIp = (): void => {
    apiGet<{ addresses: string[]; port: number }>('/api/info')
      .then(setNetworkInfo)
      .catch(() => onNotice('No se pudo consultar la IP local'))
  }

  useEffect(() => {
    let cancelled = false
    apiGet<Settings>('/api/settings')
      .then((s) => {
        if (!cancelled) {
          setDraft({ ...DEFAULT_PRINTER, ...s.printer })
          setSoundEnabled(s.orders_sound_enabled)
          setCompletePin(s.orders_complete_pin)
          setNotaAmount(String(s.nota_amount ?? 80))
          setLegalName(s.legal_name ?? '')
          setRfc(s.rfc ?? '')
        }
      })
      .catch(() => undefined)
    apiGet<Terminal[]>('/api/terminals')
      .then((lista) => {
        if (!cancelled) setCajas(lista)
      })
      .catch(() => undefined)
    apiGet<Persona[]>('/api/users')
      .then((lista) => {
        if (!cancelled) setPersonas(lista)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [])

  const set = <K extends keyof PrinterDraft>(key: K, value: PrinterDraft[K]): void => {
    setDraft((prev) => ({ ...prev, [key]: value }))
  }

  const save = async (): Promise<void> => {
    setBusy('save')
    try {
      await apiPut<Settings>('/api/settings', {
        printer: draft,
        orders_sound_enabled: soundEnabled,
        orders_complete_pin: completePin,
        legal_name: legalName.trim(),
        rfc: rfc.trim().toUpperCase(),
        nota_amount: Number(notaAmount) > 0 ? Number(notaAmount) : 0
      })
      onNotice('Ajustes guardados')
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'No se pudo guardar la configuración')
    } finally {
      setBusy(null)
    }
  }

  const test = async (): Promise<void> => {
    setBusy('test')
    try {
      await apiPut<Settings>('/api/settings', { printer: draft })
      const r = await apiPost<{ ok: boolean; message: string }>('/api/printer/test')
      onNotice(r.message)
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'No se pudo imprimir la prueba')
    } finally {
      setBusy(null)
    }
  }

  const servidorRemoto = window.fruty?.serverUrl ?? ''

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="mx-auto max-w-2xl space-y-8">
        <div className="pos-card" data-tone={servidorRemoto ? 2 : 0}>
          <span className="pos-tag">Servidor</span>
          {servidorRemoto ? (
            <div className="text-sm text-zinc-700">
              <p className="font-bold">Esta caja usa el servidor de otra computadora (Caja 1).</p>
              <p className="mt-1 text-zinc-500">
               Está pegada a <code className="rounded bg-zinc-100 px-1">{servidorRemoto}</code>. Todo
                (pedidos, folios, corte) se guarda ahí; esta computadora no guarda nada. Si esa
                computadora se apaga, esta caja no puede cobrar.
              </p>
            </div>
          ) : (
            <div className="text-sm text-zinc-700">
              <p className="font-bold">Esta computadora es el servidor (Caja 1).</p>
              <p className="mt-1 text-zinc-500">
                Las otras cajas del negocio se conectan a esta misma computadora. Si hay más de una
                caja, sus direcciones aparecen en "Pantallas remotas".
              </p>
            </div>
          )}
        </div>

        <div>
          <h2 className="pos-title pos-title--sm">Impresora de tickets</h2>
          <p className="mt-1 text-sm text-zinc-500">
            Configura la térmica del establecimiento (RPT006S, 80 mm). Elige USB (driver de
            Windows) si la conectas por cable a la PC, o red TCP/IP si la usas por Ethernet.
          </p>
        </div>

        <div className="pos-card has-tag flex items-center justify-between gap-4" data-tone="2">
          <span className="pos-tag">Diseño del menú público</span>
          <div>
            <p className="text-sm text-zinc-600">Cambia colores, banner y acomoda la pantalla como en un editor visual.</p>
          </div>
          <button type="button" onClick={onOpenCustomizer} className="shrink-0 rounded-xl bg-emerald-800 px-4 py-2.5 text-sm font-bold text-white hover:bg-emerald-700">
            Abrir personalizador
          </button>
        </div>

        <div className="pos-card has-tag space-y-4" data-tone="0">
          <span className="pos-tag">Pantallas remotas</span>
          <div>
            <p className="text-sm text-zinc-500">
              Abre cada pantalla del negocio y consulta las direcciones por IP local (misma red).
            </p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <a
              href="/menu?mode=list"
              target="_blank"
              rel="noreferrer"
              className="rounded-xl bg-emerald-800 px-4 py-2.5 text-center text-sm font-bold text-white hover:bg-emerald-700"
            >
              Menú estático
            </a>
            <a
              href="/menu?mode=slides"
              target="_blank"
              rel="noreferrer"
              className="rounded-xl bg-emerald-800 px-4 py-2.5 text-center text-sm font-bold text-white hover:bg-emerald-700"
            >
              Menú en slides
            </a>
            <button
              type="button"
              onClick={loadIp}
              className="rounded-xl border border-emerald-800 px-4 py-2.5 text-sm font-bold text-emerald-800 hover:bg-emerald-50"
            >
              IP local
            </button>
            <a
              href="/pedidos"
              target="_blank"
              rel="noreferrer"
              className="rounded-xl border border-emerald-800 px-4 py-2.5 text-center text-sm font-bold text-emerald-800 hover:bg-emerald-50"
            >
              Pantalla de pedidos
            </a>
            <a
              href="/completar"
              target="_blank"
              rel="noreferrer"
              className="rounded-xl border border-emerald-800 px-4 py-2.5 text-center text-sm font-bold text-emerald-800 hover:bg-emerald-50"
            >
              Pantalla de completado
            </a>
          </div>
          {networkInfo && (
            <div className="space-y-1 rounded-xl bg-emerald-50 p-4 text-xs text-emerald-900 ring-1 ring-emerald-200">
              {networkInfo.addresses.length === 0
                ? 'No se encontró una IP local'
                : (
                  <>
                    <div>
                      Menú estático: <code className="rounded bg-emerald-100 px-1">{networkInfo.addresses.map((ip) => `http://${ip}:${networkInfo.port}/menu?mode=list`).join(' · ')}</code>
                    </div>
                    <div>
                      Menú en slides: <code className="rounded bg-emerald-100 px-1">{networkInfo.addresses.map((ip) => `http://${ip}:${networkInfo.port}/menu?mode=slides`).join(' · ')}</code>
                    </div>
                    <div>
                      Pedidos: <code className="rounded bg-emerald-100 px-1">{networkInfo.addresses.map((ip) => `http://${ip}:${networkInfo.port}/pedidos`).join(' · ')}</code>
                    </div>
                    <div>
                      Completado: <code className="rounded bg-emerald-100 px-1">{networkInfo.addresses.map((ip) => `http://${ip}:${networkInfo.port}/completar`).join(' · ')}</code>
                    </div>
                  </>
                )}
            </div>
          )}
        </div>

        <div className="pos-card has-tag space-y-5" data-tone="1">
          <span className="pos-tag">Cocina e impresora</span>
            <div>
              <label className="mb-1 block text-sm font-semibold text-zinc-700">Razón social (encabezado del ticket)</label>
              <input
                value={legalName}
                onChange={(e) => setLegalName(e.target.value)}
                placeholder="Nombre del propietario o del negocio"
                className="w-full rounded-lg border border-zinc-200 px-3 py-2 text-sm focus:border-emerald-800 focus:outline-none"
              />
              <p className="mt-1 text-xs text-zinc-400">
                Se imprime como primera línea del ticket, arriba del nombre del negocio.
              </p>
              <label className="mt-3 block text-sm font-semibold text-zinc-700">RFC</label>
              <input
                value={rfc}
                onChange={(e) => setRfc(e.target.value.toUpperCase())}
                placeholder="RFC del negocio"
                maxLength={13}
                className="mt-1 w-full rounded-lg border border-zinc-200 px-3 py-2 text-sm uppercase focus:border-emerald-800 focus:outline-none"
              />
              <p className="mt-1 text-xs text-zinc-400">Se imprime justo debajo de la razón social.</p>
            </div>
            <div>
              <label className="mb-1 block text-sm font-semibold text-zinc-700">PIN para completar pedidos</label>
              <input
                value={completePin}
                onChange={(e) => setCompletePin(e.target.value)}
                placeholder="Vacío = función desactivada"
                className="w-full rounded-lg border border-zinc-200 px-3 py-2 text-sm focus:border-emerald-800 focus:outline-none"
              />
              <p className="mt-1 text-xs text-zinc-400">
                Con este PIN se entra a la pantalla de completado desde otro dispositivo para marcar lo surtido.
              </p>
            </div>
            <div>
              <label className="mb-1 block text-sm font-semibold text-zinc-700">Precio del cobro por nota (comedor)</label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={notaAmount}
                onChange={(e) => setNotaAmount(e.target.value)}
                className="w-full rounded-lg border border-zinc-200 px-3 py-2 text-sm focus:border-emerald-800 focus:outline-none"
              />
              <p className="mt-1 text-xs text-zinc-400">
                Precio fijo para el personal que come con cargo (empleados del aeropuerto, etc.): se cobra
                este monto sin importar lo que consuma y el ticket se imprime sin importes.
              </p>
            </div>
            <label className="flex cursor-pointer items-center justify-between rounded-xl border border-zinc-200 px-4 py-3">
              <span className="text-sm font-semibold text-zinc-700">Aviso sonoro en pantalla de pedidos</span>
              <input
                type="checkbox"
                checked={soundEnabled}
                onChange={(e) => setSoundEnabled(e.target.checked)}
                className="h-5 w-5 accent-emerald-800"
              />
            </label>
          <label className="flex cursor-pointer items-center justify-between rounded-xl border border-zinc-200 px-4 py-3">
            <span className="text-sm font-semibold text-zinc-700">Imprimir ticket al cobrar</span>
            <input
              type="checkbox"
              checked={draft.enabled}
              onChange={(e) => set('enabled', e.target.checked)}
              className="h-5 w-5 accent-emerald-800"
            />
          </label>

          <div>
            <label className="mb-1 block text-sm font-semibold text-zinc-700">Conexión</label>
            <select
              value={draft.interface}
              onChange={(e) => set('interface', e.target.value)}
              className="w-full rounded-lg border border-zinc-200 px-3 py-2 text-sm focus:border-emerald-800 focus:outline-none"
            >
              <option value="driver">USB (driver de Windows)</option>
              <option value="usb">USB raw (/dev/usb/lp0, Linux)</option>
              <option value="tcp">Red (Ethernet, puerto 9100)</option>
            </select>
          </div>

          {draft.interface === 'driver' && (
            <div>
              <label className="mb-1 block text-sm font-semibold text-zinc-700">
                Nombre de la impresora
              </label>
              <input
                value={draft.printerName}
                onChange={(e) => set('printerName', e.target.value)}
                placeholder="Nombre exacto del driver instalado"
                className="w-full rounded-lg border border-zinc-200 px-3 py-2 text-sm focus:border-emerald-800 focus:outline-none"
              />
              <p className="mt-1 text-xs text-zinc-400">
                Déjalo en blanco para usar la impresora predeterminada de Windows.
              </p>
            </div>
          )}

          {draft.interface === 'tcp' && (
            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2">
                <label className="mb-1 block text-sm font-semibold text-zinc-700">Dirección IP</label>
                <input
                  value={draft.ip}
                  onChange={(e) => set('ip', e.target.value)}
                  placeholder="192.168.1.50"
                  className="w-full rounded-lg border border-zinc-200 px-3 py-2 text-sm focus:border-emerald-800 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-sm font-semibold text-zinc-700">Puerto</label>
                <input
                  type="number"
                  value={draft.port}
                  onChange={(e) => set('port', Number(e.target.value) || 9100)}
                  className="w-full rounded-lg border border-zinc-200 px-3 py-2 text-sm focus:border-emerald-800 focus:outline-none"
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-sm font-semibold text-zinc-700">Ancho del papel</label>
              <select
                value={draft.widthMM}
                onChange={(e) => set('widthMM', Number(e.target.value) as PrinterDraft['widthMM'])}
                className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2"
              >
                <option value={58}>58 mm</option>
                <option value={80}>80 mm</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-sm font-semibold text-zinc-700">Fabricante</label>
              <input
                value={draft.vendor}
                onChange={(e) => set('vendor', e.target.value)}
                className="w-full rounded-lg border border-zinc-200 px-3 py-2 text-sm focus:border-emerald-800 focus:outline-none"
              />
            </div>
          </div>
        </div>


        <div className="pos-card space-y-4">
          <div className="pos-tag">Cajas y personal</div>

          <div>
            <h2 className="pos-title pos-title--sm">Esta caja</h2>
            <p className="mt-1 text-sm text-zinc-500">
              Elige de qué caja es este equipo. Cada venta y cada ticket quedan marcados con su
              nombre, y el corte separa el dinero de una caja y del otro.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {cajas.filter((c) => c.is_active).map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => elegirCaja(c.name)}
                  className={`rounded-xl px-4 py-2.5 text-sm font-bold ${
                    caja === c.name ? 'bg-emerald-800 text-white' : 'border border-zinc-300 text-zinc-700 hover:border-emerald-600'
                  }`}
                >
                  {c.name}
                </button>
              ))}
            </div>
          </div>

          {isAdmin() && (
            <>
              <div className="border-t border-zinc-100 pt-4">
                <h2 className="pos-title pos-title--sm">Cajas registradas</h2>
                <div className="mt-3 space-y-2">
                  {cajas.map((c) => (
                    <div key={c.id} className="flex items-center justify-between rounded-xl bg-zinc-50 px-3 py-2">
                      <span className={`text-sm font-semibold ${c.is_active ? 'text-zinc-800' : 'text-zinc-400 line-through'}`}>
                        {c.name}
                      </span>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            const r = await apiDelete<{ deactivated: boolean }>(`/api/terminals/${c.id}`)
                            onNotice(r.deactivated ? `${c.name} se desactivó (tiene ventas registradas)` : `${c.name} se eliminó`)
                            await cargarCajas()
                          } catch (err) {
                            onNotice(err instanceof Error ? err.message : 'No se pudo quitar la caja')
                          }
                        }}
                        className="text-xs font-bold text-red-600 hover:underline"
                      >
                        Quitar
                      </button>
                    </div>
                  ))}
                </div>
                <div className="mt-3 flex gap-2">
                  <input
                    value={nuevaCaja}
                    onChange={(e) => setNuevaCaja(e.target.value)}
                    placeholder="Nombre de la caja (Caja 2)"
                    className="flex-1 rounded-lg border border-zinc-200 px-3 py-2 text-sm focus:border-emerald-800 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      if (!nuevaCaja.trim()) return
                      try {
                        await apiPost('/api/terminals', { name: nuevaCaja.trim() })
                        setNuevaCaja('')
                        await cargarCajas()
                      } catch (err) {
                        onNotice(err instanceof Error ? err.message : 'No se pudo crear la caja')
                      }
                    }}
                    className="rounded-lg bg-emerald-800 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-700"
                  >
                    Agregar
                  </button>
                </div>
              </div>

              <div className="border-t border-zinc-100 pt-4">
                <h2 className="pos-title pos-title--sm">Personas</h2>
                <p className="mt-1 text-sm text-zinc-500">
                  Al abrir el POS cada quien entra con su nombre y PIN, así cada venta queda con
                  responsable. Solo administración puede dar de alta o cambiar PIN.
                </p>
                <div className="mt-3 space-y-2">
                  {personas.map((u) => (
                    <div key={u.id} className="flex items-center justify-between rounded-xl bg-zinc-50 px-3 py-2">
                      {editando === u.id ? (
                        <div className="flex flex-1 flex-wrap items-center gap-2">
                          <input
                            value={editPersona.name}
                            onChange={(e) => setEditPersona({ ...editPersona, name: e.target.value })}
                            className="w-40 rounded-lg border border-zinc-200 px-2 py-1.5 text-sm"
                          />
                          <input
                            value={editPersona.pin}
                            onChange={(e) => setEditPersona({ ...editPersona, pin: e.target.value.replace(/\D/g, '') })}
                            placeholder="Nuevo PIN"
                            className="w-32 rounded-lg border border-zinc-200 px-2 py-1.5 text-sm"
                          />
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                const body: Record<string, unknown> = { name: editPersona.name.trim() }
                                if (editPersona.pin) body.pin = editPersona.pin
                                await apiPut(`/api/users/${u.id}`, body)
                                setEditando(null)
                                setEditPersona({ name: '', pin: '' })
                                onNotice('Persona actualizada')
                                await cargarPersonas()
                              } catch (err) {
                                onNotice(err instanceof Error ? err.message : 'No se pudo actualizar')
                              }
                            }}
                            className="rounded-lg bg-emerald-800 px-3 py-1.5 text-xs font-bold text-white"
                          >
                            Guardar
                          </button>
                          <button type="button" onClick={() => setEditando(null)} className="text-xs font-bold text-zinc-500">
                            Cancelar
                          </button>
                        </div>
                      ) : (
                        <>
                          <span className={`text-sm font-semibold ${u.is_active ? 'text-zinc-800' : 'text-zinc-400 line-through'}`}>
                            {u.name}
                            <span className="ml-2 text-xs font-normal text-zinc-500">
                              {u.role === 'admin' ? 'Administración' : 'Caja'}
                            </span>
                          </span>
                          <div className="flex gap-3">
                            <button
                              type="button"
                              onClick={() => {
                                setEditando(u.id)
                                setEditPersona({ name: u.name, pin: '' })
                              }}
                              className="text-xs font-bold text-emerald-800 hover:underline"
                            >
                              Editar
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await apiDelete(`/api/users/${u.id}`)
                                  onNotice(`${u.name} quedó fuera de la lista`)
                                  await cargarPersonas()
                                } catch (err) {
                                  onNotice(err instanceof Error ? err.message : 'No se pudo dar de baja')
                                }
                              }}
                              className="text-xs font-bold text-red-600 hover:underline"
                            >
                              Dar de baja
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  ))}
                </div>
                <div className="mt-3 grid grid-cols-[1fr_7rem_8rem_auto] gap-2">
                  <input
                    value={nuevaPersona.name}
                    onChange={(e) => setNuevaPersona({ ...nuevaPersona, name: e.target.value })}
                    placeholder="Nombre"
                    className="rounded-lg border border-zinc-200 px-3 py-2 text-sm focus:border-emerald-800 focus:outline-none"
                  />
                  <input
                    value={nuevaPersona.pin}
                    onChange={(e) => setNuevaPersona({ ...nuevaPersona, pin: e.target.value.replace(/\D/g, '') })}
                    placeholder="PIN"
                    className="rounded-lg border border-zinc-200 px-3 py-2 text-sm focus:border-emerald-800 focus:outline-none"
                  />
                  <select
                    value={nuevaPersona.role}
                    onChange={(e) => setNuevaPersona({ ...nuevaPersona, role: e.target.value })}
                    className="rounded-lg border border-zinc-200 px-3 py-2 text-sm focus:border-emerald-800 focus:outline-none"
                  >
                    <option value="cajero">Caja</option>
                    <option value="admin">Administración</option>
                  </select>
                  <button
                    type="button"
                    onClick={async () => {
                      if (!nuevaPersona.name.trim() || !nuevaPersona.pin) {
                        onNotice('Escribe nombre y PIN (4 a 6 números)')
                        return
                      }
                      try {
                        await apiPost('/api/users', {
                          name: nuevaPersona.name.trim(),
                          pin: nuevaPersona.pin,
                          role: nuevaPersona.role
                        })
                        setNuevaPersona({ name: '', pin: '', role: 'cajero' })
                        onNotice('Persona agregada')
                        await cargarPersonas()
                      } catch (err) {
                        onNotice(err instanceof Error ? err.message : 'No se pudo agregar')
                      }
                    }}
                    className="rounded-lg bg-emerald-800 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-700"
                  >
                    Agregar
                  </button>
                </div>
              </div>
            </>
          )}
        </div>

        <div className="flex flex-wrap gap-3">
          <button
            onClick={() => void save()}
            disabled={busy !== null}
            className="rounded-xl bg-emerald-800 px-6 py-3 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            {busy === 'save' ? 'Guardando…' : 'Guardar'}
          </button>
          <button
            onClick={() => void test()}
            disabled={busy !== null}
            className="rounded-xl border border-emerald-800 px-6 py-3 text-sm font-bold text-emerald-800 hover:bg-emerald-50 disabled:opacity-50"
          >
            {busy === 'test' ? 'Imprimiendo…' : 'Imprimir prueba'}
          </button>
        </div>
      </div>
    </div>
  )
}