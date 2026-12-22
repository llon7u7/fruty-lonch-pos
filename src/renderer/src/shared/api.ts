import { cajaDeEsteEquipo } from './caja'

interface ApiOk<T> {
  ok: true
  data: T
}

interface ApiError {
  ok: false
  error: string
}

type ApiResponse<T> = ApiOk<T> | ApiError

async function parse<T>(res: Response, path: string): Promise<T> {
  let body: ApiResponse<T> | null = null
  try {
    body = (await res.json()) as ApiResponse<T>
  } catch {
    body = null
  }
  if (!res.ok) {
    const reason = body && body.ok === false ? body.error.trim() : ''
    throw new Error(reason || `Servidor respondió ${res.status} en ${path}`)
  }
  if (!body) throw new Error(`El servidor devolvió una respuesta ilegible en ${path}`)
  if (!body.ok) throw new Error(body.error || 'Error desconocido')
  return body.data
}

function headers(extra?: Record<string, string>): Record<string, string> {
  const h: Record<string, string> = { ...extra }
  // de qué caja viene la llamada: el pedido y el corte quedan atribuidos a este equipo
  const caja = cajaDeEsteEquipo()
  if (caja) h['x-fruty-terminal'] = caja
  return h
}

export async function apiGet<T>(path: string): Promise<T> {
  const res = await fetch(path, { headers: headers(), cache: 'no-store' })
  return parse<T>(res, path)
}

export async function apiPost<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method: 'POST',
    headers: headers({ 'Content-Type': 'application/json' }),
    body: body === undefined ? undefined : JSON.stringify(body)
  })
  return parse<T>(res, path)
}

export async function apiPostWithAuth<T>(path: string, body: unknown, token: string): Promise<T> {
  const res = await fetch(path, {
    method: 'POST',
    headers: headers({
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`
    }),
    body: JSON.stringify(body)
  })
  return parse<T>(res, path)
}

export async function apiPut<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(path, {
    method: 'PUT',
    headers: headers({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(body)
  })
  return parse<T>(res, path)
}

export async function apiPutWithAuth<T>(path: string, body: unknown, token: string): Promise<T> {
  const res = await fetch(path, {
    method: 'PUT',
    headers: headers({
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`
    }),
    body: JSON.stringify(body)
  })
  return parse<T>(res, path)
}

export async function apiDelete<T>(path: string): Promise<T> {
  const res = await fetch(path, { method: 'DELETE', headers: headers() })
  return parse<T>(res, path)
}

export async function apiDeleteWithAuth<T>(path: string, token: string): Promise<T> {
  const res = await fetch(path, {
    method: 'DELETE',
    headers: headers({ Authorization: `Bearer ${token}` })
  })
  return parse<T>(res, path)
}
