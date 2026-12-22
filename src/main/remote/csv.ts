export type Cell = string | number | boolean | null | undefined

/**
 * CSV que Excel abre bien (BOM UTF-8 y saltos CRLF). Los textos que empiezan con `=`, `+`, `-` o `@`
 * se escriben con un apóstrofo delante: las incidencias traen texto libre y una celda así se
 * ejecutaría como fórmula al abrirla en Excel.
 */
export function toCsv(rows: Cell[][]): string {
  const cell = (value: Cell): string => {
    if (value === null || value === undefined) return ''
    if (typeof value === 'number') return Number.isFinite(value) ? String(value) : ''
    if (typeof value === 'boolean') return value ? 'Sí' : 'No'
    const text = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
  }
  return '\uFEFF' + rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n'
}
