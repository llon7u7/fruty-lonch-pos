import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { clientConfigPath } from './client-mode'

export const CAJA_UNO = 'Caja 1'
export const CAJA_DOS = 'Caja 2'

/**
 * Primera vez: la app pregunta "¿qué caja eres?" y guarda la respuesta en `caja.json`. Ese
 * archivo es la respuesta a "¿cómo sé qué caja es este equipo?" en cada llamada a la API
 * (cabecera `x-fruty-terminal`), y su existencia hace que la pregunta solo salga una vez.
 *
 * Caja 1 = esta computadora guarda los datos y levanta el servidor (no hay fruty-server.json).
 * Caja 2 = no guarda nada: `fruty-server.json` apunta al servidor de la Caja 1.
 */
export function registerConfigPath(userData: string): string {
  return path.join(userData, 'caja.json')
}

export function readRegisterConfig(userData: string): { caja: string } | null {
  const archivo = registerConfigPath(userData)
  if (!existsSync(archivo)) return null
  try {
    const crudo = JSON.parse(readFileSync(archivo, 'utf8').replace(/^\uFEFF/, '')) as { caja?: unknown }
    const caja = typeof crudo.caja === 'string' ? crudo.caja.trim() : ''
    return caja === '' ? null : { caja }
  } catch {
    return null
  }
}

export function writeRegisterConfig(userData: string, caja: string): void {
  writeFileSync(registerConfigPath(userData), `${JSON.stringify({ caja }, null, 2)}\n`, 'utf8')
}

export function writeServerConfig(userData: string, serverUrl: string): void {
  writeFileSync(clientConfigPath(userData), `${JSON.stringify({ server: serverUrl }, null, 2)}\n`, 'utf8')
}

/** Si alguien elije "Caja 1" en una máquina que antes era cliente, hay que borrar la dirección. */
export function clearServerConfig(userData: string): void {
  const archivo = clientConfigPath(userData)
  if (existsSync(archivo)) rmSync(archivo, { force: true })
}

/**
 * Pantalla local de la primera vez (data: URL, sin servidor detrás). Si ya hay una dirección de
 * Caja 1 guardada, la Caja 2 viene preseleccionada con esa dirección: es el caso de una laptop a
 * la que se le puso el archivo a mano, y así queda con un clic.
 */
export function primeraVezHtml(serverActual: string): string {
  const urlInicial = serverActual
  const marcada = serverActual === '' ? '' : ' marcada'
  return `<!doctype html><html lang="es"><head><meta charset="utf-8">
<title>Fruty Lonch — ¿qué caja eres?</title><style>
body{font-family:system-ui,sans-serif;background:#fdf6ec;color:#4a312c;margin:0;padding:2rem 1.5rem}
.caja{max-width:620px;margin:0 auto}
h1{font-size:1.7rem;margin:0 0 .3rem}p.sub{color:#684027;margin:0 0 1.6rem;line-height:1.5}
.op{display:flex;flex-direction:column;gap:.9rem}
button.op{background:#fff;border:2px solid #d9c6ae;border-radius:14px;padding:1.1rem 1.2rem;text-align:left;
 cursor:pointer;font:inherit;color:#4a312c;display:block;width:100%}
button.op:hover{border-color:#2f6b4f;background:#f6fff9}
button.op strong{display:block;font-size:1.1rem;margin-bottom:.2rem}
button.op span{color:#684027;font-size:.92rem;line-height:1.4}
.oculto{display:none}
label{display:block;font-weight:700;margin:1.4rem 0 .4rem}
input{width:100%;box-sizing:border-box;font:inherit;padding:.8rem;border:2px solid #d9c6ae;border-radius:12px;color:#4a312c}
input:focus{outline:none;border-color:#2f6b4f}
.enviar{background:#2f6b4f;color:#fff;border:0;border-radius:12px;padding:.9rem 1.6rem;font:inherit;
 font-weight:700;cursor:pointer;margin-top:1rem;width:100%}
.enviar:disabled{opacity:.6;cursor:default}
.volver{background:none;border:0;color:#2f6b4f;font:inherit;font-weight:700;cursor:pointer;margin-top:1rem;padding:.4rem 0}
.err{color:#a3241c;font-weight:700;margin-top:1rem;min-height:1.2rem}
.pista{color:#684027;font-size:.88rem;margin:.4rem 0 0;line-height:1.4}
.aviso{background:#fff6e0;border:1px solid #e0c48c;border-radius:12px;padding:.7rem .9rem;margin-bottom:1.2rem;font-size:.92rem}
</style></head><body><div class="caja">
<h1>¿Qué caja eres?</h1>
<p class="sub">Esta pregunta solo se hace una vez. La Caja 1 guarda los datos y la Caja 2 se
conecta a ella; las dos comparten el mismo corte de caja.</p>
<div id="aviso" class="aviso${serverActual === '' ? ' oculto' : ''}">Ya había una dirección de Caja 1
guardada en esta computadora. Solo confirma que sea correcta.</div>
<div id="opciones" class="op">
<button type="button" class="op" onclick="elegir('Caja 1')"><strong>Soy la Caja 1</strong>
<span>En esta computadora se guardan los pedidos, el menú y los turnos. Necesita estar encendida
todo el día.</span></button>
<button type="button" class="op${marcada}" onclick="elegir('Caja 2')"><strong>Soy la Caja 2</strong>
<span>No guarda nada: se conecta a la Caja 1 por la red local. Si la Caja 1 está apagada, aquí no se
puede cobrar.</span></button>
</div>
<div id="pregunta" class="oculto">
<label for="url">¿Dónde está la Caja 1? Escribe su dirección</label>
<input id="url" type="text" value="${urlInicial}" placeholder="http://192.168.0.10:4780" autocomplete="off">
<p className="pista">Se ve en la Caja 1: abre su app, Ajustes → Pantallas remotas. Empieza con
<code>http://</code> y termina en <code>:4780</code>.</p>
<button type="button" class="enviar" id="conectar">Conectar</button>
<button type="button" class="volver" onclick="volver()">&larr; Volver</button>
</div>
<div class="err" id="err"></div>
</div><script>
function mostrar(id, visible){document.getElementById(id).classList.toggle('oculto', !visible)}
function elegir(caja){
  if(caja === 'Caja 1'){enviar('Caja 1', '');return}
  mostrar('opciones', false);mostrar('pregunta', true)
  document.getElementById('url').focus()
}
function volver(){mostrar('pregunta', false);mostrar('opciones', true)}
function fallar(msg){document.getElementById('err').textContent = msg}
async function enviar(caja, url){
  const boton = document.getElementById('conectar')
  if(boton)boton.disabled = true
  fallar('')
  try{
    const puente = window.fruty && window.fruty.responderPrimeraVez
    if(!puente)throw new Error('No se pudo abrir la configuración de la caja')
    const r = await puente(caja, url)
    if(r && r.ok === false)fallar(r.error || 'Revisa los datos')
  }catch(e){fallar(e && e.message ? e.message : 'Revisa los datos');if(boton)boton.disabled = false}
}
document.getElementById('conectar').addEventListener('click', function(){
  enviar('Caja 2', document.getElementById('url').value)
})
document.getElementById('url').addEventListener('keydown', function(e){
  if(e.key === 'Enter'){e.preventDefault();enviar('Caja 2', this.value)}
})
</script></body></html>`
}
