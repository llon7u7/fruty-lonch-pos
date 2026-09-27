import { apiGet, apiPost } from './api'

export interface SessionUser {
  id: number
  name: string
  role: 'admin' | 'cajero'
}

interface StoredSession {
  token: string
  user: SessionUser
}

const SESSION_KEY = 'fruty.session'
const TERMINAL_KEY = 'fruty.terminal'

let cache: StoredSession | null | undefined

export function session(): StoredSession | null {
  if (cache === undefined) {
    const raw = localStorage.getItem(SESSION_KEY)
    try {
      cache = raw ? (JSON.parse(raw) as StoredSession) : null
    } catch {
      cache = null
    }
  }
  return cache
}

export function token(): string {
  return session()?.token ?? ''
}

export function currentUser(): SessionUser | null {
  return session()?.user ?? null
}

export function isAdmin(): boolean {
  return currentUser()?.role === 'admin'
}

export function setSession(next: StoredSession | null): void {
  cache = next
  if (next) localStorage.setItem(SESSION_KEY, JSON.stringify(next))
  else localStorage.removeItem(SESSION_KEY)
}

export async function login(name: string, pin: string): Promise<SessionUser> {
  const r = await apiPost<{ token: string; user: SessionUser }>('/api/auth/session', { name, pin })
  setSession({ token: r.token, user: r.user })
  return r.user
}

export async function logout(): Promise<void> {
  try {
    await apiPost('/api/auth/logout')
  } catch {
    // si el servidor no responde igual se olvida la sesión local
  }
  setSession(null)
}

/** Nombre de la caja de ESTE equipo (Ajustes → "Esta caja"). Viaja en cada llamada a la API. */
export function terminal(): string {
  return localStorage.getItem(TERMINAL_KEY) ?? ''
}

export function setTerminal(name: string): void {
  if (name) localStorage.setItem(TERMINAL_KEY, name)
  else localStorage.removeItem(TERMINAL_KEY)
}

export async function checkSession(): Promise<SessionUser | null> {
  const stored = session()
  if (!stored) return null
  try {
    const r = await apiGet<{ user: SessionUser }>('/api/auth/session')
    setSession({ token: stored.token, user: r.user })
    return r.user
  } catch {
    return null
  }
}
