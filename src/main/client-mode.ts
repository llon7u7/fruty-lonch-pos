import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

export function clientConfigPath(userData: string): string {
  return path.join(userData, 'fruty-server.json')
}

/**
 * Modo CAJA 2 (cliente): la app no guarda nada y solo habla con el servidor de la Caja 1.
 * La dirección se busca en este orden: argumento `--server=`, variable de entorno
 * `FRUTY_SERVER_URL` o el archivo `fruty-server.json` (lo escribe
 * `npm run client:ip -- http://ip-caja1:4780`). Sin nada de eso devuelve '' y la app arranca
 * como servidor, que es el estado normal de la Caja 1.
 *
 * Un archivo corrupto no debe dejar al sistema sin cobrar: mejor se ignora y se arranca como
 * servidor que tronar en la pantalla de arranque.
 */
export function resolveServerUrl(userData: string, argv: string[] = [], env: string | undefined = undefined): string {
  const arg = argv.find((a) => a.startsWith('--server='))
  const candidatos: Array<string | undefined> = [arg?.slice('--server='.length), env]
  const archivo = clientConfigPath(userData)
  if (existsSync(archivo)) {
    try {
      candidatos.push((JSON.parse(readFileSync(archivo, 'utf8')) as { server?: unknown }).server as string)
    } catch {
      // archivo roto: se ignora
    }
  }
  for (const c of candidatos) {
    const limpio = (c ?? '').trim().replace(/\/+$/, '')
    if (limpio !== '') return limpio.startsWith('http') ? limpio : `http://${limpio}`
  }
  return ''
}
