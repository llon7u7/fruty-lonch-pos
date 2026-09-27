import fs from 'node:fs'
import path from 'node:path'

export interface MenuTheme {
  name: string
  label: string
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
  hero: {
    image: string
    title: string
  }
  footnote: string
  pos?: Record<string, { x: number; y: number; w: number }>
}

export const DEFAULT_THEME: MenuTheme = {
  name: 'default',
  label: 'Fruty Lonch (plantilla predeterminada)',
  colors: {
    primary: '#26a060',
    secondary: '#17352a',
    accent: '#dcbf40',
    background: '#f8f7ef',
    surface: '#ffffff',
    text: '#17352a',
    textMuted: '#5f6d66'
  },
  font: {
    heading: "'Trebuchet MS', system-ui, sans-serif",
    body: "system-ui, sans-serif"
  },
  layout: {
    columns: 3,
    showPrices: true,
    showCategories: true
  },
  hero: {
    image: '',
    title: ''
  },
  footnote: 'Gracias por su visita ♥',
  pos: {}
}

export function defaultThemePath(templatesDir: string): string {
  return path.join(templatesDir, 'menu', DEFAULT_THEME.name, 'theme.json')
}

export function ensureDefaultTheme(templatesDir: string): void {
  const target = defaultThemePath(templatesDir)
  if (fs.existsSync(target)) return
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.writeFileSync(target, JSON.stringify(DEFAULT_THEME, null, 2), 'utf8')
}

export function writeMenuTheme(templatesDir: string, templateName: string, patch: Partial<MenuTheme>): MenuTheme {
  const dir = path.join(templatesDir, 'menu', templateName)
  const file = path.join(dir, 'theme.json')
  const current = readMenuTheme(templatesDir, templateName)
  const merged: MenuTheme = { ...current, ...patch }
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(file, JSON.stringify(merged, null, 2), 'utf8')
  return merged
}

export function readMenuTheme(templatesDir: string, templateName: string): MenuTheme {
  const dir = path.join(templatesDir, 'menu', templateName || DEFAULT_THEME.name)
  const file = path.join(dir, 'theme.json')
  if (fs.existsSync(file)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<MenuTheme>
      const theme = { ...DEFAULT_THEME, ...parsed }
      const legacy = theme.colors.primary === '#c62828' && theme.colors.secondary === '#2e7d32' && theme.colors.accent === '#ffb300'
      if (legacy) theme.colors = { ...DEFAULT_THEME.colors }
      return theme
    } catch {
      return DEFAULT_THEME
    }
  }
  return DEFAULT_THEME
}