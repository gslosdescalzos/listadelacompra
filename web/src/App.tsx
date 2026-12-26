import { useEffect, useState } from 'react'
import { ApiError, api, getToken, setToken, setUnauthorizedHandler } from './api.ts'
import { Account } from './components/Account.tsx'
import { Inventory } from './components/Inventory.tsx'
import { Login } from './components/Login.tsx'
import { MenuCalendar } from './components/MenuCalendar.tsx'
import { Shopping } from './components/Shopping.tsx'
import { Icon, Toasts, toast } from './components/ui.tsx'
import { start, stop, useStore } from './store.ts'
import type { User } from './types.ts'

const TABS = [
  { id: 'lista', label: 'Lista', icon: 'cart' },
  { id: 'inventario', label: 'Inventario', icon: 'box' },
  { id: 'menu', label: 'Menú', icon: 'calendar' },
  { id: 'cuenta', label: 'Cuenta', icon: 'user' },
] as const
type Tab = (typeof TABS)[number]['id']

const readTab = (): Tab => TABS.find((t) => t.id === location.hash.replace(/^#\/?/, ''))?.id ?? 'lista'

export function App() {
  const [user, setUser] = useState<User | null>(null)
  const [checking, setChecking] = useState(!!getToken())
  const [offline, setOffline] = useState(false)
  const [tab, setTab] = useState(readTab)
  const { data, status } = useStore()

  const leave = () => {
    setToken(null)
    stop()
    setUser(null)
  }

  const check = () => {
    setOffline(false)
    setChecking(true)
    api
      .me()
      .then((r) => setUser(r.user))
      .catch((e) => {
        if (e instanceof ApiError && e.status !== 401) setOffline(true)
      })
      .finally(() => setChecking(false))
  }

  useEffect(() => {
    setUnauthorizedHandler(() => {
      leave()
      toast('Tu sesión ha terminado. Vuelve a entrar.')
    })
    if (getToken()) check()
    const on = () => setTab(readTab())
    addEventListener('hashchange', on)
    return () => removeEventListener('hashchange', on)
  }, [])

  useEffect(() => {
    if (user) start()
  }, [user])

  if (checking) return <p className="full">Cargando…</p>
  if (offline)
    return (
      <div className="full">
        <p>No se puede conectar con el servidor.</p>
        <button className="btn primary" onClick={check}>
          Volver a probar
        </button>
      </div>
    )
  if (!user)
    return (
      <>
        <Login
          onLogin={(token, u) => {
            setToken(token)
            setUser(u)
          }}
        />
        <Toasts />
      </>
    )

  return (
    <div className="app">
      <header className="topbar">
        <img src="/brand/logo-blanco.webp" alt="Los Descalzos" />
        <nav>
          {TABS.map((t) => (
            <a key={t.id} href={`#/${t.id}`} aria-current={tab === t.id ? 'page' : undefined}>
              <Icon name={t.icon} />
              {t.label}
            </a>
          ))}
        </nav>
        <span className={`live ${status === 'en directo' ? 'on' : status === 'sin conexión' ? 'off' : ''}`} role="status">
          {status === 'en directo' ? 'En directo' : status === 'sin conexión' ? 'Sin conexión' : 'Conectando'}
        </span>
      </header>
      <main className={tab === 'menu' ? 'wide' : ''}>
        {tab === 'cuenta' ? (
          <Account
            user={user}
            onLogout={() => {
              void api.logout().catch(() => {})
              leave()
            }}
          />
        ) : !data ? (
          <p className="empty">{status === 'sin conexión' ? 'No se puede conectar con el servidor. Se sigue intentando…' : 'Cargando…'}</p>
        ) : tab === 'lista' ? (
          <Shopping data={data} />
        ) : tab === 'inventario' ? (
          <Inventory data={data} />
        ) : (
          <MenuCalendar data={data} />
        )}
      </main>
      <Toasts />
    </div>
  )
}
