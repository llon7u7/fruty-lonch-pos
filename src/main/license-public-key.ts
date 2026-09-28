/**
 * Llave PÚBLICA con la que se validan los códigos de activación.
 *
 * OJO: aquí solo va la pública. La privada la tiene el dueño del sistema
 * (fruty-licencias/llave-privada.pem) y nunca entra a la app: con esto el
 * restaurante no puede fabricar un código ni alargar la licencia, ni aunque
 * desarme el código. La app tampoco tiene con qué firmar uno nuevo.
 */
export const LICENSE_PUBLIC_KEY_B64 =
  'MCowBQYDK2VwAyEApG6TLUkmVY8vw1Gu4mhUNr5AW8/Lc8N1YF8tR9zjr+Q='
