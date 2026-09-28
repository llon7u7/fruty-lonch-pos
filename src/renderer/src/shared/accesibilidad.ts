import { apiGet } from './api'
import type { Settings } from './types'

/**
 * Accesibilidad: el cliente pidió letra y botones más grandes, y poder ajustarlo desde Ajustes.
 * Los dos ajustes viajan como multiplicadores y las pantallas los aplican con las variables CSS
 * --ui-fs y --ui-btn (ver el bloque de accesibilidad en styles.css). 1 = como estaba.
 */
export const NIVELES = [
  { valor: 1, etiqueta: 'Normal' },
  { valor: 1.15, etiqueta: 'Grande' },
  { valor: 1.3, etiqueta: 'Muy grande' }
] as const

/** Los botones tienen más recorrido que la letra: 1.25 y 1.5 se notan al dedo. */
export const NIVELES_BOTONES = [
  { valor: 1, etiqueta: 'Normal' },
  { valor: 1.25, etiqueta: 'Grande' },
  { valor: 1.5, etiqueta: 'Muy grande' }
] as const

export function aplicarEscala(fuente: number, botones: number): void {
  const raiz = document.documentElement
  // los nombres tienen que ser los mismos que usa el bloque de accesibilidad de styles.css
  raiz.style.setProperty('--ui-fs', String(fuente))
  raiz.style.setProperty('--ui-botones', String(botones))
}

let yaCargada = false

/**
 * Aplica la escala guardada en el servidor. Se puede llamar desde cualquier pantalla: la primera
 * vez lee /api/settings y las siguientes no vuelven a pedirlo. Si el servidor no responde se
 * queda el valor de la hoja de estilos (que ya trae la letra grande de fábrica).
 */
export function aplicarEscalaGuardada(): void {
  if (yaCargada) return
  yaCargada = true
  void apiGet<Settings>('/api/settings')
    .then((s) => {
      aplicarEscala(s.ui_font_scale > 0 ? s.ui_font_scale : 1.1, s.ui_button_scale > 0 ? s.ui_button_scale : 1.15)
    })
    .catch(() => {
      /* sin servidor: se queda la escala por defecto */
    })
}
