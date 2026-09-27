import { useEffect } from 'react'
import type { ReactNode } from 'react'

interface ModalProps {
  title: string
  onClose: () => void
  children: ReactNode
  wide?: boolean
  /** Color de la etiqueta y el borde: verde (default), rojo (acciones destructivas) o amarillo. */
  tone?: 'green' | 'red' | 'yellow'
}

const TONE_INDEX = { green: 0, red: 1, yellow: 2 } as const

export default function Modal({ title, onClose, children, wide, tone = 'green' }: ModalProps): React.JSX.Element {
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="pos-modal-backdrop" onClick={onClose}>
      <div
        className={`pos-modal${wide ? ' pos-modal--wide' : ''}`}
        data-tone={TONE_INDEX[tone]}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
      >
        <span className="pos-tag pos-modal-tag">{title}</span>
        <button type="button" onClick={onClose} className="pos-modal-close" aria-label="Cerrar">
          ✕
        </button>
        <div className="pos-modal-body">{children}</div>
      </div>
    </div>
  )
}