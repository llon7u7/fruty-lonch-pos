import { timingSafeEqual } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { hashPin } from '../db'

/**
 * Configuración y usuarios del panel remoto de solo lectura. Viven en un archivo aparte
 * (`panel-remoto.json`, junto a la base de datos) y no en la base: así el panel no necesita
 * poder escribir nunca en `fruty-pos.db`. Las contraseñas se guardan como `sal:hash` (scrypt,
 * el mismo `hashPin` que usan los PIN del POS). El archivo lo administra `scripts/panel-usuario.cjs`.
 */
export const PANEL_FILE = 'panel-remoto.json'
export const DEFAULT_PANEL_PORT = 4781

export interface PanelUser {
  username: string
  /** `sal:hash`, nunca la contraseña en claro. */
  password: string
}

export interface PanelConfig {
  port: number
  /** `auto` = solo la interfaz de Tailscale (100.64.0.0/10). También puede ser una IP concreta. */
  host: string
  session_hours: number
  users: PanelUser[]
}

export function panelConfigPath(dataDir: string): string {
  return path.join(dataDir, PANEL_FILE)
}

function asConfig(raw: unknown): PanelConfig | null {
  if (typeof raw !== 'object' || raw === null) return null
  const r = raw as Record<string, unknown>
  const users: PanelUser[] = Array.isArray(r['users'])
    ? r['users']
        .filter((u): u is Record<string, unknown> => typeof u === 'object' && u !== null)
        .map((u) => ({ username: String(u['username'] ?? '').trim(), password: String(u['password'] ?? '') }))
        .filter((u) => u.username !== '' && u.password.includes(':'))
    : []
  const port = Number(r['port'])
  const hours = Number(r['session_hours'])
  return {
    port: Number.isInteger(port) && port > 0 && port < 65536 ? port : DEFAULT_PANEL_PORT,
    host: typeof r['host'] === 'string' && r['host'].trim() !== '' ? r['host'].trim() : 'auto',
    session_hours: Number.isFinite(hours) && hours >= 1 && hours <= 72 ? hours : 8,
    users
  }
}

/** Lee la configuración; `null` si no existe o está dañada (el panel simplemente no arranca). */
export function readPanelConfig(dataDir: string): PanelConfig | null {
  try {
    return asConfig(JSON.parse(fs.readFileSync(panelConfigPath(dataDir), 'utf8')))
  } catch {
    return null
  }
}

/** Usuarios con caché por fecha de modificación: agregar o quitar uno surte efecto sin reiniciar. */
export function createUserStore(dataDir: string): () => PanelUser[] {
  let mtime = -1
  let users: PanelUser[] = []
  return () => {
    try {
      const m = fs.statSync(panelConfigPath(dataDir)).mtimeMs
      if (m !== mtime) {
        mtime = m
        users = readPanelConfig(dataDir)?.users ?? []
      }
    } catch {
      mtime = -1
      users = []
    }
    return users
  }
}

const DUMMY = `${'0'.repeat(32)}:${'0'.repeat(128)}`

/** Compara en tiempo constante. Con un usuario inexistente igual gasta un scrypt (no delata cuáles existen). */
export function checkPassword(password: string, stored: string | null): boolean {
  const value = stored ?? DUMMY
  const sep = value.indexOf(':')
  const salt = value.slice(0, sep)
  const expected = Buffer.from(value.slice(sep + 1), 'hex')
  const actual = Buffer.from(hashPin(password, salt), 'hex')
  const same = expected.length === actual.length && timingSafeEqual(expected, actual)
  return stored !== null && same
}
