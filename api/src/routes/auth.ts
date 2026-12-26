import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { clearFailures, createSession, deleteSession, isLockedOut, recordFailure, verifyPassword } from '../auth.ts'
import { type Ctx, HttpError, clientIp, requireUser } from '../app.ts'

const loginBody = z.object({
  username: z.string().trim().min(1, 'Escribe tu usuario').max(64),
  password: z.string().min(1, 'Escribe tu contraseña').max(200),
})

export function authRoutes(app: FastifyInstance, { db, config }: Ctx) {
  app.post('/api/auth/login', async (req) => {
    const { username, password } = loginBody.parse(req.body)
    const key = `${clientIp(req, config)}|${username.toLowerCase()}`
    if (isLockedOut(key)) throw new HttpError(429, 'Demasiados intentos. Espera 15 minutos y vuelve a probar.')

    const row = db
      .prepare('SELECT id, username, display_name, password_hash, is_admin, active FROM users WHERE username = ?')
      .get(username) as
      | { id: number; username: string; display_name: string; password_hash: string; is_admin: number; active: number }
      | undefined
    const ok = await verifyPassword(row?.active ? row.password_hash : null, password)
    if (!row || !ok) {
      recordFailure(key)
      throw new HttpError(401, 'Usuario o contraseña incorrectos')
    }
    clearFailures(key)
    const token = createSession(db, row.id, config.SESSION_HOURS)
    return {
      token,
      user: { id: row.id, username: row.username, display_name: row.display_name, is_admin: row.is_admin === 1 },
    }
  })

  app.post('/api/auth/logout', async (req, reply) => {
    if (req.token) deleteSession(db, req.token)
    return reply.status(204).send()
  })

  app.get('/api/auth/me', async (req) => ({ user: requireUser(req) }))
}
