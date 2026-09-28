export interface MenuTheme {
  colors: {
    primary: string
    secondary: string
    accent: string
    background: string
    surface: string
    text: string
    textMuted: string
  }
  font: {
    heading: string
    body: string
  }
  layout: {
    columns: number
    showPrices: boolean
    showCategories: boolean
  }
  footnote: string
}

/**
 * Diseño del menú público, fijo en el código. El cliente decidió no editarlo nunca (ni por
 * festividades), así que se quitó el personalizador y esto ya no se cambia ni desde el POS ni
 * desde la base: si algún día hay que cambiar un color, se cambia aquí.
 * Estos son los valores con los que quedó el menú, no los de arranque.
 */
export const MENU_THEME: MenuTheme = {
  colors: {
    primary: '#1f2937',
    secondary: '#475569',
    accent: '#0f766e',
    background: '#f8fafc',
    surface: '#ffffff',
    text: '#212121',
    textMuted: '#616161'
  },
  font: {
    heading: "'Trebuchet MS', system-ui, sans-serif",
    body: 'system-ui, sans-serif'
  },
  layout: {
    columns: 3,
    showPrices: true,
    showCategories: true
  },
  footnote: 'Gracias por su visita ♥'
}
