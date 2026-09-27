import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

export function clientConfigPath(userData: string): string {
  return path.join(userData, 'fruty-server.json')
}

/** Acepta `192.168.1.78:4780`, `http://192.168.1.78:4780/` o con ruta, y deja una base limpia. */
export function normalizeServerUrl(entrada: string): string {
  const limpio = entrada.trim().replace(/\/+$/, '')
  if (limpio === '') return ''
  return limpio.startsWith('http') ? limpio : `http://${limpio}`
}

/**
 * Modo CAJA 2 (cliente): la app no guarda nada y solo habla con el servidor de la Caja 1.
 * La dirección se busca en este orden: argumento `--server=`, variable de entorno
 * `FRUTY_SERVER_URL` o el archivo `fruty-server.json` (lo escribe la pantalla "¿qué caja eres?",
 * o a mano con `npm run client:ip -- http://ip-caja1:4780`). Sin nada de eso devuelve '' y la app
 * arranca como servidor, que es el estado normal de la Caja 1.
 *
 * El BOM se quita antes de parsear: PowerShell y varios editores de Windows lo agregan al guardar
 * y `JSON.parse` truena con él, que es como una caja se queda de servidor sin avisar.
 *
 * Un archivo corrupto no debe dejar al sistema sin cobrar: se ignora y se arranca como servidor,
 * pero se avisa por consola, porque fallar en silencio es el peor modo de fallar.
 */
export function resolveServerUrl(userData: string, argv: string[] = [], env: string | undefined = undefined): string {
  const arg = argv.find((a) => a.startsWith('--server='))
  const candidatos: Array<string | undefined> = [arg?.slice('--server='.length), env]
  const archivo = clientConfigPath(userData)
  if (existsSync(archivo)) {
    try {
      candidatos.push(
        (JSON.parse(readFileSync(archivo, 'utf8').replace(/^\uFEFF/, '')) as { server?: unknown }).server as string
      )
    } catch {
      console.warn(`[fruty] ${archivo} está dañado y se ignoró: esta computadora arrancó como servidor`)
    }
  }
  for (const c of candidatos) {
    const limpio = normalizeServerUrl(c ?? '')
    if (limpio !== '') return limpio
  }
  return ''
}
