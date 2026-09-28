import { randomBytes } from 'node:crypto'
import { hashPin, type Db } from './db'

export interface AppSettings {
  brand_name: string
  legal_name: string
  rfc: string
  slogan: string
  iva_rate: number
  currency: string
  colors: {
    primary: string
    secondary: string
    accent: string
    background: string
    surface: string
    text: string
    textMuted: string
  }
  menu_hero_image: string
  menu_template: string
  menu_display_mode: 'list' | 'slides' | 'auto'
  /** Puerto aparte que solo sirve el menú, para abrirlo a internet sin exponer el POS. */
  public_menu_enabled: boolean
  public_menu_port: number
  orders_sound_enabled: boolean
  /** Solo para escribir: se guarda con hash y nunca se devuelve. Ver setCompletePin. */
  orders_complete_pin: string
  orders_complete_pin_set: boolean
  nota_amount: number
  printer: {
    enabled: boolean
    interface: string
    vendor: string
    widthMM: number
    printerName: string
    ip: string
    port: number
  }
}

const DEFAULTS: AppSettings = {
  brand_name: 'Fruty Lonch',
  legal_name: 'Francisco Morales Figueroa',
  rfc: 'MOFF630819L53',
  slogan: 'Comida fresca y rápida',
  iva_rate: 0.16,
  currency: 'MXN',
  colors: {
    primary: '#26a060',
    secondary: '#17352a',
    accent: '#dcbf40',
    background: '#f8f7ef',
    surface: '#ffffff',
    text: '#17352a',
    textMuted: '#5f6d66'
  },
  menu_hero_image: '',
  menu_template: 'default',
  menu_display_mode: 'auto',
  orders_sound_enabled: true,
  orders_complete_pin: '',
  orders_complete_pin_set: false,
  public_menu_enabled: false,
  public_menu_port: 4781,
  nota_amount: 80,
  printer: {
    enabled: false,
    interface: '',
    vendor: '',
    widthMM: 80,
    printerName: '',
    ip: '',
    port: 9100
  }
}

export function getSettings(db: Db): AppSettings {
  const rows = db.all<{ key: string; value: string }>('SELECT key, value FROM settings')
  const stored: Record<string, unknown> = {}
  for (const row of rows) {
    try {
      stored[row.key] = JSON.parse(row.value)
    } catch {
      stored[row.key] = row.value
    }
  }
  const settings = { ...DEFAULTS, ...stored } as AppSettings
  const legacy = settings.colors.primary === '#c62828' && settings.colors.secondary === '#2e7d32' && settings.colors.accent === '#ffb300'
  if (legacy) settings.colors = { ...DEFAULTS.colors }
  // El PIN de completado se guarda con hash (ver setCompletePin): lo que sale de aquí es solo
  // la bandera de "ya hay uno puesto", nunca el PIN. Antes se mandaba en claro y cualquiera que
  // abriera /api/settings se lo llevaba.
  settings.orders_complete_pin = ''
  settings.orders_complete_pin_set = stored['orders_complete_pin_hash'] !== undefined
  return settings
}

/** Valida un PIN contra el que está guardado (hashPin, scrypt con sal). */
export function completePinMatches(db: Db, pin: string): boolean {
  const guardada = getSettingRaw(db, 'orders_complete_pin_hash')
  if (guardada === null) return false
  const separador = guardada.indexOf(':')
  if (separador < 0) return false
  return hashPin(pin, guardada.slice(0, separador)) === guardada.slice(separador + 1)
}

function getSettingRaw(db: Db, key: string): string | null {
  const row = db.get<{ value: string }>('SELECT value FROM settings WHERE key = ?', key)
  if (!row) return null
  return row.value
}

/**
 * Guarda el PIN de completado con hash. Cadena vacía = no tocar el que ya hay; para quitarlo
 * se manda `null`. Nunca se guarda en claro.
 */
export function setCompletePin(db: Db, pin: unknown): void {
  if (pin === undefined) return
  if (pin === null) {
    db.run('DELETE FROM settings WHERE key = ?', 'orders_complete_pin_hash')
    return
  }
  if (typeof pin !== 'string') return
  if (pin.trim() === '') return
  const salt = randomBytes(16).toString('hex')
  db.run(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    'orders_complete_pin_hash',
    `${salt}:${hashPin(pin.trim(), salt)}`
  )
}

export function setSetting(db: Db, key: string, value: unknown): void {
  db.run(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    key,
    JSON.stringify(value)
  )
}