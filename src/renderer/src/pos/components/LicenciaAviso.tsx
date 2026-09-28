import { useLicencia } from '../../shared/licencia'

/**
 * Aviso de la suscripción. Va siempre arriba del POS (y en las pantallas de cocina) mientras la
 * licencia no esté al día: primero es un recado amable, y solo cuando ya pasó la cortesía se
 * avisa que se quedó en una sola caja o que está suspendedido. Nunca tapa la pantalla ni impide
 * trabajar: a la venta se le avisa igual desde la propia pantalla de cobro.
 */
export function LicenciaAviso({ compacto = false }: { compacto?: boolean }) {
  const lic = useLicencia()
  if (!lic || lic.stage === 'activa') return null
  const texto = lic.mensajeCajaSecundaria || lic.mensaje
  if (texto === '') return null
  const tono = lic.stage === 'bloqueada' ? 'rojo' : lic.stage === 'una_caja' ? 'naranja' : 'ambar'
  return (
    <div className={`lic-aviso es-${tono}${compacto ? ' es-compacto' : ''}`} role="status">
      <strong>Licencia</strong>
      <span>{texto}</span>
    </div>
  )
}
