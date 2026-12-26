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

const USER_KEY = 'listacompra.user'
const savedUser = (): User | null => {
  try {
    return getToken() ? JSON.parse(localStorage.getItem(USER_KEY) ?? 'null') : null
  } catch {
    return null
  }
}

const TABS = [
  { id: 'lista', label: 'Lista', icon: 'cart' },
  { id: 'inventario', label: 'Inventario', icon: 'box' },
  { id: 'menu', label: 'Menú', icon: 'calendar' },
  { id: 'cuenta', label: 'Cuenta', icon: 'user' },
] as const
type Tab = (typeof TABS)[number]['id']

const readTab = (): Tab => TABS.find((t) => t.id === location.hash.replace(/^#\/?/, ''))?.id ?? 'lista'

export function App() {
  const [user, setUser] = useState(savedUser)
  const [checking, setChecking] = useState(!!getToken() && !user)
  const [offline, setOffline] = useState(false)
  const [tab, setTab] = useState(readTab)
  const { data, status, unsent } = useStore()

  const enter = (u: User) => {
    localStorage.setItem(USER_KEY, JSON.stringify(u))
    setUser(u)
  }
  const leave = (forget: boolean) => {
    setToken(null)
    localStorage.removeItem(USER_KEY)
    stop(forget)
    setUser(null)
  }

  const check = () => {
    setOffline(false)
    setChecking(!user)
    api
      .me()
      .then((r) => enter(r.user))
      .catch((e) => {
        if (e instanceof ApiError && e.status !== 401) setOffline(!user)
      })
      .finally(() => setChecking(false))
  }

  useEffect(() => {
    setUnauthorizedHandler(() => {
      leave(false)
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
  useEffect(() => {
    scrollTo(0, 0)
  }, [tab])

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
            enter(u)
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
          {status === 'en directo' ? 'En directo' : status === 'sin conexión' ? (unsent ? `Sin conexión, ${unsent} sin enviar` : 'Sin conexión') : 'Conectando'}
        </span>
      </header>
      <main className={tab === 'menu' ? 'wide' : ''}>
        {tab === 'cuenta' ? (
          <Account
            user={user}
            onLogout={() => {
              void api.logout().catch(() => {})
              leave(true)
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
