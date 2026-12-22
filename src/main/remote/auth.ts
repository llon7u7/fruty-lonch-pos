import { randomBytes } from 'node:crypto'

/** Sesiones en memoria: si se reinicia el POS, la secretaria vuelve a entrar y ya. */
interface Session {
  username: string
  expiresAt: number
}

const MAX_FAILS = 5
const LOCK_MS = 15 * 60 * 1000

export class PanelAuth {
  private sessions = new Map<string, Session>()
  private fails = new Map<string, { count: number; lockedUntil: number }>()

  constructor(private ttlMs: number) {}

  /** Segundos que faltan para poder reintentar; 0 si no está bloqueado. */
  lockedFor(key: string): number {
    const f = this.fails.get(key)
    if (!f || f.lockedUntil <= Date.now()) return 0
    return Math.ceil((f.lockedUntil - Date.now()) / 1000)
  }

  recordFailure(key: string): void {
    const f = this.fails.get(key) ?? { count: 0, lockedUntil: 0 }
    if (f.lockedUntil > 0 && f.lockedUntil <= Date.now()) {
      f.count = 0
      f.lockedUntil = 0
    }
    f.count += 1
    if (f.count >= MAX_FAILS) f.lockedUntil = Date.now() + LOCK_MS
    this.fails.set(key, f)
  }

  recordSuccess(key: string): void {
    this.fails.delete(key)
  }

  create(username: string): { token: string; maxAgeSeconds: number } {
    this.sweep()
    const token = randomBytes(32).toString('hex')
    this.sessions.set(token, { username, expiresAt: Date.now() + this.ttlMs })
    return { token, maxAgeSeconds: Math.floor(this.ttlMs / 1000) }
  }

  /** Devuelve el usuario de la sesión, o `null` si no existe, venció o el usuario ya no está permitido. */
  verify(token: string | null, isAllowed: (username: string) => boolean): string | null {
    if (!token) return null
    const s = this.sessions.get(token)
    if (!s) return null
    if (s.expiresAt <= Date.now() || !isAllowed(s.username)) {
      this.sessions.delete(token)
      return null
    }
    return s.username
  }

  destroy(token: string | null): void {
    if (token) this.sessions.delete(token)
  }

  private sweep(): void {
    const now = Date.now()
    for (const [t, s] of this.sessions) if (s.expiresAt <= now) this.sessions.delete(t)
    for (const [k, f] of this.fails) if (f.lockedUntil <= now && f.count < MAX_FAILS) this.fails.delete(k)
  }
}
