const CAJA_KEY = 'fruty.caja'

/**
 * Nombre de la caja de ESTE equipo. En la app de escritorio lo decidió la pantalla "¿qué caja eres?"
 * (viene en `window.fruty.caja`); en el navegador no hay app, así que se usa lo que se haya elegido
 * en Ajustes. Viaja en la cabecera `x-fruty-terminal` de cada llamada, y con ella cada venta y cada
 * pedido quedan atribuidos a la caja de la que salieron.
 */
export function cajaDeEsteEquipo(): string {
  return window.fruty?.caja || localStorage.getItem(CAJA_KEY) || ''
}

export function setCajaDeEsteEquipo(nombre: string): void {
  if (nombre) localStorage.setItem(CAJA_KEY, nombre)
  else localStorage.removeItem(CAJA_KEY)
}
