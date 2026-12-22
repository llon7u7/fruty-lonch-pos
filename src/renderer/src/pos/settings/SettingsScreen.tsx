import { useEffect, useState } from 'react'
import {
  apiDelete,
  apiDeleteWithAuth,
  apiGet,
  apiPost,
  apiPostWithAuth,
  apiPut,
  apiPutWithAuth
} from '../../shared/api'
import { cajaDeEsteEquipo, setCajaDeEsteEquipo } from '../../shared/caja'
import { NIVELES, NIVELES_BOTONES, aplicarEscala } from '../../shared/accesibilidad'
import { refrescarLicencia, useLicencia } from '../../shared/licencia'
import { fmtDate } from '../../shared/format'
import type { Settings } from '../../shared/types'

interface Terminal {
  id: number
  name: string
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
  onCajaChange: (name: string) => void
  authToken: string | null
  onAuthToken: (token: string) => void
}): React.JSX.Element {
  const { onNotice, onCajaChange, authToken, onAuthToken } = props
  const [draft, setDraft] = useState<PrinterDraft>(DEFAULT_PRINTER)
  const [soundEnabled, setSoundEnabled] = useState(true)
  const [completePin, setCompletePin] = useState('')
  const [completePinPuesto, setCompletePinPuesto] = useState(false)
  const [notaAmount, setNotaAmount] = useState('80')
  const [usdExchangeRate, setUsdExchangeRate] = useState('18')
  const [escalaFuente, setEscalaFuente] = useState(1.1)
  const [escalaBotones, setEscalaBotones] = useState(1.15)
  const [legalName, setLegalName] = useState('')
  const [rfc, setRfc] = useState('')
  const [busy, setBusy] = useState<'save' | 'test' | null>(null)
  const [codigo, setCodigo] = useState('')
  const [activando, setActivando] = useState(false)
  const [licMsg, setLicMsg] = useState('')
  const lic = useLicencia()
  const [networkInfo, setNetworkInfo] = useState<{ addresses: string[]; port: number } | null>(null)
  const [cajas, setCajas] = useState<Terminal[]>([])
  const [caja, setCaja] = useState(() => cajaDeEsteEquipo())
  const cajaDecidida = window.fruty?.caja ?? ''
  const [nuevaCaja, setNuevaCaja] = useState('')

  const elegirFuente = (valor: number): void => {
    setEscalaFuente(valor)
    aplicarEscala(valor, escalaBotones)
  }

  const elegirBotones = (valor: number): void => {
    setEscalaBotones(valor)
    aplicarEscala(escalaFuente, valor)
  }

  const cargarCajas = async (): Promise<void> => {
    try {
      setCajas(await apiGet<Terminal[]>('/api/terminals'))
    } catch {
      onNotice('No se pudieron cargar las cajas')
    }
  }

  const elegirCaja = (name: string): void => {
    setCaja(name)
    setCajaDeEsteEquipo(name)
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
          setCompletePin('')
          setCompletePinPuesto(Boolean(s.orders_complete_pin_set))
          setEscalaFuente(s.ui_font_scale > 0 ? s.ui_font_scale : 1.1)
          setEscalaBotones(s.ui_button_scale > 0 ? s.ui_button_scale : 1.15)
          void loadIp()
          setNotaAmount(String(s.nota_amount ?? 80))
          setUsdExchangeRate(String(s.usd_exchange_rate > 0 ? s.usd_exchange_rate : 18))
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
  return () => {
      cancelled = true
    }
  }, [])

  const set = <K extends keyof PrinterDraft>(key: K, value: PrinterDraft[K]): void => {
    setDraft((prev) => ({ ...prev, [key]: value }))
  }

  const putSettings = (body: Partial<Settings>): Promise<Settings> =>
    authToken
      ? apiPutWithAuth<Settings>('/api/settings', body, authToken)
      : apiPut<Settings>('/api/settings', body)

  const save = async (): Promise<void> => {
    setBusy('save')
    try {
      const pinToSet = completePin.trim()
      const updated = await putSettings({
        printer: draft,
        orders_sound_enabled: soundEnabled,
        orders_complete_pin: completePin === '' ? undefined : completePin,
        ui_font_scale: escalaFuente,
        ui_button_scale: escalaBotones,
        legal_name: legalName.trim(),
        rfc: rfc.trim().toUpperCase(),
        nota_amount: Number(notaAmount) > 0 ? Number(notaAmount) : 0,
        usd_exchange_rate: Number(usdExchangeRate)
      })
      if (!authToken && updated.orders_complete_pin_set && pinToSet !== '') {
        const session = await apiPost<{ token: string }>('/api/auth/login', { pin: pinToSet })
        onAuthToken(session.token)
      }
      setCompletePinPuesto(updated.orders_complete_pin_set)
      setCompletePin('')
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
      await putSettings({ printer: draft })
      const r = authToken
        ? await apiPostWithAuth<{ ok: boolean; message: string }>('/api/printer/test', {}, authToken)
        : await apiPost<{ ok: boolean; message: string }>('/api/printer/test')
      onNotice(r.message)
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'No se pudo imprimir la prueba')
    } finally {
      setBusy(null)
    }
  }

  const servidorRemoto = window.fruty?.serverUrl ?? ''

  const activar = async (): Promise<void> => {
    setActivando(true)
    setLicMsg('')
    try {
      if (authToken) await apiPostWithAuth('/api/license/activate', { codigo }, authToken)
      else await apiPost('/api/license/activate', { codigo })
      const estado = await refrescarLicencia()
      setCodigo('')
      setLicMsg('Listo, el servicio quedó activo.')
      props.onNotice(
        estado && estado.stage === 'activa' ? `Licencia activa hasta el ${fmtDate(estado.expira)}` : 'Código activado'
      )
    } catch (e) {
      setLicMsg(e instanceof Error ? e.message : 'No se pudo activar')
    } finally {
      setActivando(false)
    }
  }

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

        <div className="pos-card has-tag space-y-4" data-tone="0">
          <span className="pos-tag">Licencia</span>
          <div>
            <p className="text-sm text-zinc-500">
              {lic
                ? lic.stage === 'activa'
                  ? 'Servicio al día. Aquí se pega el código que te da el proveedor cuando pagas.'
                  : 'Pega aquí el código de acceso que te da el proveedor para seguir usando el servicio.'
                : 'Pega aquí el código de acceso que te da el proveedor.'}
            </p>
          </div>
          {lic && (
            <div>
              <div className="lic-dato">
                <b>Estado</b>
                <span>
                  {lic.stage === 'activa'
                    ? `Al día hasta el ${fmtDate(lic.expira)}`
                    : lic.stage === 'cortesia'
                      ? `Vencida, ${lic.diasRestantes} día(s) de cortesía`
                      : lic.stage === 'una_caja'
                        ? 'Vencida: solo una caja puede cobrar'
                        : 'Suspendido'}
                </span>
              </div>
              {lic.cliente && (
                <div className="lic-dato">
                  <b>Negocio</b>
                  <span>{lic.cliente}</span>
                </div>
              )}
              {lic.cajaPermitida && (
                <div className="lic-dato">
                  <b>Caja principal</b>
                  <span>{lic.cajaPermitida}</span>
                </div>
              )}
            </div>
          )}
          <div className="lic-form">
            <textarea
              value={codigo}
              onChange={(e) => setCodigo(e.target.value)}
              placeholder="FRUTY-…"
              aria-label="Código de acceso"
            />
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => void activar()}
                disabled={activando || codigo.trim() === ''}
                className="rounded-xl bg-emerald-800 px-4 py-2.5 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {activando ? 'Activando…' : 'Activar'}
              </button>
              {licMsg && <span className="text-sm text-zinc-600">{licMsg}</span>}
            </div>
          </div>
        </div>

        <div className="pos-card has-tag space-y-4" data-tone="1">
          <span className="pos-tag">Letra y botones</span>
          <div>
            <p className="text-sm text-zinc-500">
              Para que se lea y se toque más fácil. Se aplica a esta caja y a las pantallas de
              cocina, y se ve al instante: solo se guarda cuando aprietas "Guardar".
            </p>
          </div>
          <div>
            <label className="mb-1.5 block text-sm font-semibold text-zinc-700">Tamaño de la letra</label>
            <div className="flex gap-2">
              {NIVELES.map((n) => (
                <button
                  key={n.valor}
                  type="button"
                  onClick={() => elegirFuente(n.valor)}
                  className={`flex-1 rounded-xl border px-3 py-2.5 text-sm font-bold ${
                    escalaFuente === n.valor
                      ? 'border-emerald-800 bg-emerald-800 text-white'
                      : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50'
                  }`}
                >
                  <span style={{ fontSize: `${n.valor}rem` }}>{n.etiqueta}</span>
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="mb-1.5 block text-sm font-semibold text-zinc-700">Tamaño de los botones</label>
            <div className="flex gap-2">
              {NIVELES_BOTONES.map((n) => (
                <button
                  key={n.valor}
                  type="button"
                  onClick={() => elegirBotones(n.valor)}
                  className={`flex-1 rounded-xl border px-3 text-sm font-bold ${
                    escalaBotones === n.valor
                      ? 'border-emerald-800 bg-emerald-800 text-white'
                      : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50'
                  }`}
                  style={{ paddingTop: `${0.5 * n.valor}rem`, paddingBottom: `${0.5 * n.valor}rem` }}
                >
                  {n.etiqueta}
                </button>
              ))}
            </div>
            <p className="mt-1 text-xs text-zinc-400">
              "Muy grande" es para cuando se usa el dedo en una tablet o una pantalla suelta.
            </p>
          </div>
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
                placeholder={completePinPuesto ? 'Ya hay un PIN puesto: escribe uno nuevo para cambiarlo' : 'Escribe un PIN (o déjalo vacío para desactivarlo)'}
                className="w-full rounded-lg border border-zinc-200 px-3 py-2 text-sm focus:border-emerald-800 focus:outline-none"
              />
              <p className="mt-1 text-xs text-zinc-400">
                Con este PIN se entra a la pantalla de completado desde otro dispositivo para marcar lo surtido.
                {completePinPuesto && ' Ahora está guardado cifrado: nadie puede leerlo, ni siquiera desde el sistema.'}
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
            <div>
              <label className="mb-1 block text-sm font-semibold text-zinc-700">Tipo de cambio del dólar (MXN por USD)</label>
              <input
                type="number"
                min="0.01"
                step="0.01"
                value={usdExchangeRate}
                onChange={(e) => setUsdExchangeRate(e.target.value)}
                className="w-full rounded-lg border border-zinc-200 px-3 py-2 text-sm focus:border-emerald-800 focus:outline-none"
              />
              <p className="mt-1 text-xs text-zinc-400">Se usa para convertir los dólares recibidos a pesos mexicanos en ventas y cortes.</p>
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
            {cajaDecidida !== '' ? (
              <>
                <p className="mt-1 text-sm text-zinc-500">
                  Este equipo es la <span className="font-bold text-zinc-800">{cajaDecidida}</span>.
                  Se decidió cuando se instaló y sale en cada venta y cada ticket. El corte es uno
                  solo para todas las cajas, así que aquí no se separa nada.
                </p>
                <p className="mt-1 text-sm text-zinc-500">
                  No se cambia desde aquí. Si hay que cambiarlo, se borra el archivo <code>caja.json</code> de la
                  app y se abre de nuevo: vuelve a preguntar si esta computadora es la Caja 1 o la Caja 2.
                </p>
              </>
            ) : (
              <>
                <p className="mt-1 text-sm text-zinc-500">
                  Elige de qué caja es este equipo. Cada venta y cada ticket quedan marcados con su
                  nombre.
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
              </>
            )}
          </div>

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
                            const r = authToken
                              ? await apiDeleteWithAuth<{ deactivated: boolean }>(`/api/terminals/${c.id}`, authToken)
                              : await apiDelete<{ deactivated: boolean }>(`/api/terminals/${c.id}`)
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
                        if (authToken) {
                          await apiPostWithAuth('/api/terminals', { name: nuevaCaja.trim() }, authToken)
                        } else {
                          await apiPost('/api/terminals', { name: nuevaCaja.trim() })
                        }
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

          </>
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