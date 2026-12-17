import { useEffect, useState } from 'react'
import { apiGet, apiPost } from '../shared/api'
import { cajaDeEsteEquipo, setCajaDeEsteEquipo } from '../shared/caja'
import { fmtDate, fmtTime, todayISO } from '../shared/format'
import { setOnline } from '../shared/connection'
import { aplicarEscalaGuardada } from '../shared/accesibilidad'
import type { Health } from '../shared/types'
import { LicenciaAviso } from './components/LicenciaAviso'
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

  const onNav = (item: string): void => {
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
            onClick={() => onNav('Ajustes')}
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
          />
        )}
      </main>
    </div>
  )
}