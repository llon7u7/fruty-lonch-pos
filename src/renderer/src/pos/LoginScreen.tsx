import { useEffect, useState } from 'react'
import { apiGet } from '../shared/api'
import { login } from '../shared/session'
import logoUrl from '../../../brand/Logo_Fruty.svg'

interface UserListItem {
  id: number
  name: string
  role: string
  is_active: boolean
}

export default function LoginScreen(props: { onNotice: (msg: string) => void }): React.JSX.Element {
  const { onNotice } = props
  const [personas, setPersonas] = useState<UserListItem[]>([])
  const [elegido, setElegido] = useState<string | null>(null)
  const [pin, setPin] = useState('')
  const [error, setError] = useState('')
  const [cargando, setCargando] = useState(true)

  useEffect(() => {
    let cancelado = false
    apiGet<UserListItem[]>('/api/users')
      .then((lista: UserListItem[]) => {
        if (cancelado) return
        setPersonas(lista.filter((u: UserListItem) => u.is_active))
        setCargando(false)
      })
      .catch(() => {
        if (cancelado) return
        setError('No se pudo hablar con el servidor. Revisa que esté encendido.')
        setCargando(false)
      })
    return () => {
      cancelado = true
    }
  }, [])

  const teclear = (n: string): void => {
    setError('')
    if (pin.length < 6) setPin(pin + n)
  }

  const entrar = async (): Promise<void> => {
    if (!elegido || pin.length < 4) {
      setError('Elige tu nombre y escribe tu PIN')
      return
    }
    try {
      await login(elegido, pin)
      onNotice('')
    } catch (err) {
      setPin('')
      setError(err instanceof Error ? err.message : 'No se pudo iniciar sesión')
    }
  }

  return (
    <div className="flex h-full flex-col items-center justify-center gap-8 bg-zinc-100 p-8">
      <div className="text-center">
        <img src={logoUrl} alt="Fruty Lonch" className="mx-auto h-20 w-auto" />
        <h1 className="mt-3 text-2xl font-black text-emerald-900">Fruty Lonch</h1>
        <p className="text-sm text-zinc-500">¿Quién está en la caja?</p>
      </div>

      {cargando ? (
        <p className="text-sm text-zinc-500">Cargando personal…</p>
      ) : (
        <>
          <div className="grid w-full max-w-2xl grid-cols-2 gap-3 sm:grid-cols-3">
            {personas.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setElegido(p.name)
                  setPin('')
                  setError('')
                }}
                className={`rounded-2xl border-2 px-4 py-5 text-left transition ${
                  elegido === p.name
                    ? 'border-emerald-700 bg-emerald-50'
                    : 'border-zinc-200 bg-white hover:border-emerald-400'
                }`}
              >
                <div className="text-base font-bold text-zinc-800">{p.name}</div>
                <div className="text-xs text-zinc-500">{p.role === 'admin' ? 'Administración' : 'Caja'}</div>
              </button>
            ))}
          </div>

          {elegido && (
            <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-sm">
              <div className="mb-3 text-center text-sm font-semibold text-zinc-700">PIN de {elegido}</div>
              <div className="mb-4 flex justify-center gap-2">
                {[0, 1, 2, 3, 4, 5].map((i) => (
                  <span key={i} className={`h-3 w-3 rounded-full ${i < pin.length ? 'bg-emerald-700' : 'bg-zinc-200'}`} />
                ))}
              </div>
              <div className="grid grid-cols-3 gap-2">
                {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => teclear(n)}
                    className="rounded-xl bg-zinc-100 py-4 text-xl font-bold text-zinc-800 hover:bg-zinc-200"
                  >
                    {n}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    setElegido(null)
                    setPin('')
                    setError('')
                  }}
                  className="rounded-xl py-4 text-sm font-semibold text-zinc-500 hover:bg-zinc-100"
                >
                  Cambiar
                </button>
                <button
                  type="button"
                  onClick={() => teclear('0')}
                  className="rounded-xl bg-zinc-100 py-4 text-xl font-bold text-zinc-800 hover:bg-zinc-200"
                >
                  0
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPin(pin.slice(0, -1))
                    setError('')
                  }}
                  className="rounded-xl py-4 text-sm font-semibold text-zinc-500 hover:bg-zinc-100"
                >
                  Borrar
                </button>
              </div>
              <button
                type="button"
                onClick={() => void entrar()}
                className="mt-4 w-full rounded-xl bg-emerald-800 py-4 text-base font-bold text-white hover:bg-emerald-700"
              >
                Entrar
              </button>
            </div>
          )}

          {error && <p className="rounded-xl bg-red-50 px-4 py-2 text-sm font-semibold text-red-700">{error}</p>}
        </>
      )}
    </div>
  )
}
