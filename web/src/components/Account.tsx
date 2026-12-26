import { useEffect, useState } from 'react'
import { api } from '../api.ts'
import type { AdminUser, User } from '../types.ts'
import { Dialog, Field, Form, Icon, toast } from './ui.tsx'

const fail = (e: unknown) => toast((e as Error).message)

export function Account({ user, onLogout }: { user: User; onLogout: () => void }) {
  const [current, setCurrent] = useState('')
  const [password, setPassword] = useState('')
  const [repeat, setRepeat] = useState('')
  return (
    <>
      <div className="page-head">
        <div>
          <h1>{user.display_name}</h1>
          <p className="muted">
            Usuario {user.username}
            {user.is_admin && ', administrador'}
          </p>
        </div>
        <div className="actions">
          <button className="btn" onClick={onLogout}>
            Cerrar sesión
          </button>
        </div>
      </div>
      <section className="card">
        <h2>Cambiar contraseña</h2>
        <Form
          onSubmit={async () => {
            if (password !== repeat) return toast('Las contraseñas nuevas no coinciden.')
            try {
              await api.changePassword(current, password)
              setCurrent('')
              setPassword('')
              setRepeat('')
              toast('Contraseña cambiada. Se ha cerrado la sesión en los demás dispositivos.')
            } catch (e) {
              fail(e)
            }
          }}
        >
          {(busy) => (
            <>
              <input type="text" name="username" autoComplete="username" value={user.username} readOnly hidden />
              <Field label="Contraseña actual">
                <input type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required />
              </Field>
              <Field label="Contraseña nueva" hint="Al menos 8 caracteres.">
                <input type="password" autoComplete="new-password" minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} required />
              </Field>
              <Field label="Repite la nueva">
                <input type="password" autoComplete="new-password" minLength={8} value={repeat} onChange={(e) => setRepeat(e.target.value)} required />
              </Field>
              <div className="buttons">
                <button className="btn primary" disabled={busy}>
                  Cambiar contraseña
                </button>
              </div>
            </>
          )}
        </Form>
      </section>
      {user.is_admin && <Users me={user} />}
    </>
  )
}

function Users({ me }: { me: User }) {
  const [users, setUsers] = useState<AdminUser[]>([])
  const [adding, setAdding] = useState(false)
  const [resetting, setResetting] = useState<AdminUser | null>(null)
  const load = () => api.users().then((r) => setUsers(r.users)).catch(fail)
  useEffect(() => void load(), [])
  const change = (id: number, b: Parameters<typeof api.updateUser>[1]) => api.updateUser(id, b).then(load).catch(fail)

  return (
    <section className="card">
      <div className="card-head">
        <h2>Usuarios</h2>
        <button className="btn" onClick={() => setAdding(true)}>
          <Icon name="plus" /> Nuevo usuario
        </button>
      </div>
      <ul className="users">
        {users.map((u) => (
          <li key={u.id}>
            <span>
              {u.display_name} <small className="muted">{[u.username, u.is_admin && 'administrador', !u.active && 'desactivado'].filter(Boolean).join(', ')}</small>
            </span>
            {u.id !== me.id && (
              <span className="user-actions">
                <button className="link" onClick={() => setResetting(u)}>
                  Nueva contraseña
                </button>
                <button className="link" onClick={() => void change(u.id, { active: !u.active })}>
                  {u.active ? 'Desactivar' : 'Activar'}
                </button>
              </span>
            )}
          </li>
        ))}
      </ul>
      {adding && <NewUser onClose={() => setAdding(false)} onDone={load} />}
      {resetting && <ResetPassword user={resetting} onClose={() => setResetting(null)} />}
    </section>
  )
}

function NewUser({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState({ username: '', display_name: '', password: '', is_admin: false })
  return (
    <Dialog title="Nuevo usuario" onClose={onClose}>
      <Form
        onSubmit={async () => {
          try {
            await api.addUser({ ...f, display_name: f.display_name || f.username })
            toast(`Usuario ${f.username} creado`)
            onDone()
            onClose()
          } catch (e) {
            fail(e)
          }
        }}
      >
        {(busy) => (
          <>
            <Field label="Usuario" hint="Un nombre o un correo, sin espacios ni tildes.">
              <input value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} autoCapitalize="none" autoComplete="off" required autoFocus />
            </Field>
            <Field label="Nombre">
              <input value={f.display_name} onChange={(e) => setF({ ...f, display_name: e.target.value })} maxLength={60} />
            </Field>
            <Field label="Contraseña" hint="Al menos 8 caracteres. Luego puede cambiarla en su cuenta.">
              <input type="password" minLength={8} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} autoComplete="new-password" required />
            </Field>
            <label className="checkbox">
              <input type="checkbox" checked={f.is_admin} onChange={(e) => setF({ ...f, is_admin: e.target.checked })} />
              Administrador: puede crear y desactivar usuarios
            </label>
            <div className="buttons">
              <button className="btn primary" disabled={busy}>
                Crear usuario
              </button>
            </div>
          </>
        )}
      </Form>
    </Dialog>
  )
}

function ResetPassword({ user, onClose }: { user: AdminUser; onClose: () => void }) {
  const [password, setPassword] = useState('')
  return (
    <Dialog title={`Nueva contraseña para ${user.display_name}`} onClose={onClose}>
      <Form
        onSubmit={async () => {
          try {
            await api.updateUser(user.id, { password })
            toast('Contraseña cambiada. Tendrá que volver a entrar.')
            onClose()
          } catch (e) {
            fail(e)
          }
        }}
      >
        {(busy) => (
          <>
            <Field label="Contraseña nueva" hint="Al menos 8 caracteres.">
              <input type="password" minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" required autoFocus />
            </Field>
            <div className="buttons">
              <button className="btn primary" disabled={busy}>
                Guardar
              </button>
            </div>
          </>
        )}
      </Form>
    </Dialog>
  )
}
