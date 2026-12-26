import { useState } from 'react'
import { api } from '../api.ts'
import type { User } from '../types.ts'
import { Field, Form } from './ui.tsx'

export function Login({ onLogin }: { onLogin: (token: string, user: User) => void }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  return (
    <div className="login">
      <img src="/brand/logo.webp" alt="Grupo Scout Los Descalzos" />
      <h1>Lista de la compra</h1>
      <Form
        onSubmit={async () => {
          setError('')
          try {
            const r = await api.login(username, password)
            onLogin(r.token, r.user)
          } catch (e) {
            setError((e as Error).message)
          }
        }}
      >
        {(busy) => (
          <>
            <Field label="Usuario">
              <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" autoCapitalize="none" spellCheck={false} required autoFocus />
            </Field>
            <Field label="Contraseña">
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
            </Field>
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <button className="btn primary" disabled={busy}>
              {busy ? 'Entrando…' : 'Entrar'}
            </button>
          </>
        )}
      </Form>
    </div>
  )
}
