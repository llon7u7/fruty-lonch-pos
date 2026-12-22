import { useEffect, useState } from 'react'
import { apiGet, apiPost, apiPostWithAuth } from '../shared/api'
import { cajaDeEsteEquipo, setCajaDeEsteEquipo } from '../shared/caja'
import { fmtDate, fmtTime, todayISO } from '../shared/format'
import { setOnline } from '../shared/connection'
import { aplicarEscalaGuardada } from '../shared/accesibilidad'
import type { Health, Settings } from '../shared/types'
import { LicenciaAviso } from './components/LicenciaAviso'
import Modal from './components/Modal'
import CatalogScreen from './catalog/CatalogScreen'
import MenuScreen from './menu/MenuScreen'
import OrdersScreen from './orders/OrdersScreen'
import ReportsScreen from './reports/ReportsScreen'
import SaleScreen from './sale/SaleScreen'
import ShiftScreen from './shifts/ShiftScreen'
import SettingsScreen from './settings/SettingsScreen'
import SuppliersScreen from './suppliers/SuppliersScreen'
import logoUrl from '../../../brand/Logo_Fruty.svg'

const NAV_ITEMS = ['Venta', 'Pedidos', 'Catálogo', 'Menú del día', 'Turnos', 'Proveedores', 'Reportes']

export default function POSApp(): React.JSX.Element {
  aplicarEscalaGuardada()
  const [health, setHealth] = useState<Health | null>(null)
  const [connected, setConnected] = useState(false)
  const [active, setActive] = useState('Venta')
  const [notice, setNotice] = useState('')
  const [now, setNow] = useState(new Date())
  const [caja, setCaja] = useState(() => cajaDeEsteEquipo())
  const [settingsUnlocked, setSettingsUnlocked] = useState(false)
  const [settingsAuthToken, setSettingsAuthToken] = useState<string | null>(null)
  const [settingsPinOpen, setSettingsPinOpen] = useState(false)
  const [settingsPin, setSettingsPin] = useState('')
  const [settingsPinError, setSettingsPinError] = useState('')
  const [settingsPinBusy, setSettingsPinBusy] = useState(false)

  // La caja de este equipo se resuelve sola: se toma la que eligió la pantalla "¿qué caja eres?" y, si
  // el servidor todavía no la conoce (base nueva, o alguien la borró), se registra sola. Sin esto
  // las ventas se guardarían sin nombre de caja y el corte no podría separar nada.
  useEffect(() => {
    const propia = cajaDeEsteEquipo()
    if (propia === '') return
    apiGet<Array<{ id: number; name: string }>>('/api/terminals')
      .then(async (lista) => {
        if (lista.some((t) => t.name === propia)) return
        await apiPost('/api/terminals', { name: propia })
        setNotice(`Se registró la ${propia} en este sistema`)
      })
      .catch(() => undefined)
  }, [])

  // En el navegador no hay caja que venga de la app: si el servidor solo tiene una activa, se toma
  // sola, para que en una instalación de una sola caja nadie tenga que configurar nada.
  useEffect(() => {
    if (cajaDeEsteEquipo() !== '') return
    apiGet<Array<{ id: number; name: string; is_active: boolean }>>('/api/terminals')
      .then((lista) => {
        const activas = lista.filter((t) => t.is_active)
        if (activas.length === 1) {
          setCajaDeEsteEquipo(activas[0].name)
          setCaja(activas[0].name)
        }
      })
      .catch(() => undefined)
  }, [])

  useEffect(() => {
    const load = (): void => {
      apiGet<Health>('/api/health')
        .then((h) => {
          setHealth(h)
          setConnected(true)
          setOnline(true)
        })
        .catch(() => {
          setConnected(false)
          setOnline(false)
        })
    }
    load()
    const id = window.setInterval(load, 5000)
    return () => window.clearInterval(id)
  }, [])

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000)
    return () => window.clearInterval(id)
  }, [])

  const openSettings = async (): Promise<void> => {
    if (settingsUnlocked) {
      setActive('Ajustes')
      setNotice('')
      return
    }
    try {
      const settings = await apiGet<Settings>('/api/settings')
      if (!settings.orders_complete_pin_set) {
        setSettingsAuthToken(null)
        setSettingsUnlocked(true)
        setActive('Ajustes')
        setNotice('Configura el PIN de completado para proteger Ajustes.')
        return
      }
      setSettingsPin('')
      setSettingsPinError('')
      setSettingsPinOpen(true)
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'No se pudo verificar el PIN de Ajustes')
    }
  }

  const submitSettingsPin = async (event: React.FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault()
    setSettingsPinBusy(true)
    setSettingsPinError('')
    try {
      const session = await apiPost<{ token: string }>('/api/auth/login', { pin: settingsPin })
      setSettingsAuthToken(session.token)
      setSettingsUnlocked(true)
      setSettingsPinOpen(false)
      setSettingsPin('')
      setActive('Ajustes')
      setNotice('')
    } catch (err) {
      setSettingsPinError(err instanceof Error ? err.message : 'No se pudo validar el PIN')
    } finally {
      setSettingsPinBusy(false)
    }
  }

  const onNav = (item: string): void => {
    if (item === 'Ajustes') {
      void openSettings()
      return
    }
    if (settingsAuthToken) {
      void apiPostWithAuth('/api/auth/logout', {}, settingsAuthToken).catch((err) => {
        setNotice(err instanceof Error ? `Ajustes cerrados; no se pudo cerrar la sesión: ${err.message}` : 'Ajustes cerrados; no se pudo cerrar la sesión')
      })
    }
    setSettingsAuthToken(null)
    setSettingsUnlocked(false)
    setActive(item)
    setNotice('')
  }

  return (
    <div className="pos-app flex h-full flex-col">
      <header className="pos-header">
        <div className="pos-brand">
          <img src={logoUrl} alt="Fruty Lonch" className="pos-brand-logo" />
          <div>
            <div className="pos-brand-name">{health?.brand ?? 'Fruty Lonch'}</div>
            <span className="pos-chip">Punto de venta</span>
          </div>
        </div>

        <div className="pos-clock">
          <div className="pos-clock-time">{fmtTime(now)}</div>
          <div className="pos-clock-date">{fmtDate(todayISO())}</div>
        </div>

        <div className="flex items-center gap-3">
          <div className="pos-caja" title="Caja de este equipo (se cambia en Ajustes)">
            {caja || 'Sin caja'}
          </div>
          <div className={`pos-status${connected ? '' : ' is-off'}`}>
            <i />
            {connected ? 'Servidor conectado' : 'Sin servidor'}
          </div>
          <button
            type="button"
            className="pos-settings-button"
            onClick={() => void openSettings()}
            aria-label="Ajustes"
            aria-current={active === 'Ajustes' ? 'page' : undefined}
            title="Ajustes"
          >
            <span aria-hidden="true">⚙</span>
          </button>
        </div>
      </header>

      <nav className="pos-nav" aria-label="Secciones">
        {NAV_ITEMS.map((item) => (
          <button
            key={item}
            type="button"
            onClick={() => onNav(item)}
            aria-current={active === item ? 'page' : undefined}
            className={`pos-tab${active === item ? ' is-active' : ''}`}
          >
            {item}
          </button>
        ))}
      </nav>

      <LicenciaAviso />

      {notice && (
        <div className="pos-notice" role="status">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice('')} aria-label="Cerrar aviso">
            ✕
          </button>
        </div>
      )}

      <main key={active} className="pos-main flex-1 overflow-hidden">
        {active === 'Pedidos' && <OrdersScreen onNotice={setNotice} />}
        {active === 'Catálogo' && <CatalogScreen onNotice={setNotice} />}
        {active === 'Menú del día' && <MenuScreen onNotice={setNotice} />}
        {active === 'Turnos' && <ShiftScreen onNotice={setNotice} />}
        {active === 'Proveedores' && <SuppliersScreen onNotice={setNotice} />}
        {active === 'Reportes' && <ReportsScreen onNotice={setNotice} />}
        {active === 'Venta' && <SaleScreen onNotice={setNotice} />}
        {active === 'Ajustes' && (
          <SettingsScreen
            onNotice={setNotice}
            onCajaChange={setCaja}
            authToken={settingsAuthToken}
            onAuthToken={setSettingsAuthToken}
          />
        )}
      </main>
      {settingsPinOpen && (
        <Modal
          title="PIN de Ajustes"
          onClose={() => {
            setSettingsPinOpen(false)
            setSettingsPin('')
          }}
        >
          <form onSubmit={(event) => void submitSettingsPin(event)} className="space-y-4">
            <label className="block text-sm font-semibold text-zinc-700">
              Ingresa el PIN de la pantalla de pedidos
              <input
                type="password"
                autoComplete="current-password"
                value={settingsPin}
                onChange={(event) => setSettingsPin(event.target.value)}
                className="mt-2 w-full rounded-lg border border-zinc-300 px-3 py-2 font-normal"
                autoFocus
              />
            </label>
            {settingsPinError && <p className="text-sm text-red-700" role="alert">{settingsPinError}</p>}
            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => {
                  setSettingsPinOpen(false)
                  setSettingsPin('')
                }}
                className="rounded-xl border border-zinc-300 px-4 py-2.5 text-sm font-bold text-zinc-700 hover:bg-zinc-50"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={settingsPinBusy || settingsPin.trim() === ''}
                className="rounded-xl bg-emerald-800 px-4 py-2.5 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {settingsPinBusy ? 'Validando…' : 'Entrar'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  )
}