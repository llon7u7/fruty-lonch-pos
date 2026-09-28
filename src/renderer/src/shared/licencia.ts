import { useEffect, useState } from 'react'
import { apiGet } from './api'

/**
 * Suscripción mensual: el estado de la licencia vive en el servidor (caja 1), así que las dos cajas
 * y las pantallas de cocina leen lo mismo y todas ven el aviso a la vez. Aquí se mantiene una sola
 * consulta para toda la app, aunque la usen varias pantallas.
 */
export interface LicenseState {
  stage: 'activa' | 'cortesia' | 'una_caja' | 'bloqueada'
  cliente: string
  expira: string
  emitido: string
  diasRestantes: number
  hastaCortesia: string
  permiteVender: boolean
  cajaPermitida: string
  bloqueada: boolean
  mensaje: string
  mensajeCajaSecundaria: string
  estaCajaVende: boolean
}

let actual: LicenseState | null = null
let cargando = false
const oyentes = new Set<(s: LicenseState | null) => void>()

async function pedir(): Promise<void> {
  if (cargando) return
  cargando = true
  try {
    actual = await apiGet<LicenseState>('/api/license')
  } catch {
    /* sin servidor no hay nada que avisar: el POS ya avisa por su cuenta con connection.ts */
  } finally {
    cargando = false
    oyentes.forEach((f) => f(actual))
  }
}

/** Fuerza a ir por el estado ahorita (después de pegar un código, por ejemplo). */
export async function refrescarLicencia(): Promise<LicenseState | null> {
  await pedir()
  return actual
}

/** Se consulta al abrir, cada minuto y cada vez que vuelve la ventana. */export function useLicencia(): LicenseState | null {
  const [estado, setEstado] = useState<LicenseState | null>(actual)
  useEffect(() => {
    oyentes.add(setEstado)
    setEstado(actual)
    if (actual === null) void pedir()
    const t = setInterval(() => void pedir(), 60_000)
    window.addEventListener('focus', pedir)
    return () => {
      oyentes.delete(setEstado)
      clearInterval(t)
      window.removeEventListener('focus', pedir)
    }
  }, [])
  return estado
}
