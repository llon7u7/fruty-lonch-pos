import type { Db } from './db'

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
  orders_sound_enabled: boolean
  orders_complete_pin: string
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
  return settings
}

export function setSetting(db: Db, key: string, value: unknown): void {
  db.run(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    key,
    JSON.stringify(value)
  )
}