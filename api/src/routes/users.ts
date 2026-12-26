import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { createUser, deleteOtherSessions, hashPassword, passwordProblem, userExists, verifyPassword } from '../auth.ts'
import { type Ctx, HttpError, requireAdmin, requireUser } from '../app.ts'

const newUser = z.object({
  username: z.string().trim().min(1, 'Escribe el usuario').max(32),
  display_name: z.string().trim().max(60).optional(),
  password: z.string().max(200),
  is_admin: z.boolean().optional(),
})

const patchUser = z.object({
  active: z.boolean().optional(),
  is_admin: z.boolean().optional(),
  password: z.string().max(200).optional(),
  display_name: z.string().trim().min(1).max(60).optional(),
})

const changePassword = z.object({ current: z.string().max(200), password: z.string().max(200) })

export function userRoutes(app: FastifyInstance, { db, live }: Ctx) {
  app.get('/api/users', async (req) => {
    requireAdmin(req)
    const users = db
      .prepare('SELECT id, username, display_name, is_admin, active, created_at FROM users ORDER BY username')
      .all() as { is_admin: number; active: number }[]
    return { users: users.map((u) => ({ ...u, is_admin: u.is_admin === 1, active: u.active === 1 })) }
  })

  app.post('/api/users', async (req, reply) => {
    requireAdmin(req)
    const body = newUser.parse(req.body)
    if (userExists(db, body.username)) throw new HttpError(409, 'Ya existe un usuario con ese nombre')
    try {
      const id = await createUser(db, {
        username: body.username,
        password: body.password,
        displayName: body.display_name,
        isAdmin: body.is_admin,
      })
      return reply.status(201).send({ id })
    } catch (err) {
      throw new HttpError(400, (err as Error).message)
    }
  })

  app.patch<{ Params: { id: string } }>('/api/users/:id', async (req) => {
    const me = requireAdmin(req)
    const id = Number(req.params.id)
    const body = patchUser.parse(req.body)
    if (id === me.id && (body.active === false || body.is_admin === false))
      throw new HttpError(400, 'No puedes desactivarte ni quitarte el permiso de administrador a ti mismo')
    if (!db.prepare('SELECT 1 FROM users WHERE id = ?').get(id)) throw new HttpError(404, 'Usuario no encontrado')
    if (body.password !== undefined) {
      const problem = passwordProblem(body.password)
      if (problem) throw new HttpError(400, problem)
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(await hashPassword(body.password), id)
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id)
    }
    if (body.active !== undefined) {
      db.prepare('UPDATE users SET active = ? WHERE id = ?').run(body.active ? 1 : 0, id)
      if (!body.active) db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id)
    }
    if (body.password !== undefined || body.active === false) live.dropUser(id)
    if (body.is_admin !== undefined) db.prepare('UPDATE users SET is_admin = ? WHERE id = ?').run(body.is_admin ? 1 : 0, id)
    if (body.display_name !== undefined) db.prepare('UPDATE users SET display_name = ? WHERE id = ?').run(body.display_name, id)
    return { ok: true }
  })

  app.post('/api/users/me/password', async (req) => {
    const me = requireUser(req)
    const { current, password } = changePassword.parse(req.body)
    const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(me.id) as { password_hash: string }
    if (!(await verifyPassword(row.password_hash, current))) throw new HttpError(400, 'La contraseña actual no es correcta')
    const problem = passwordProblem(password)
    if (problem) throw new HttpError(400, problem)
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(await hashPassword(password), me.id)
    // Cierra las demás sesiones de este usuario, deja la actual.
    deleteOtherSessions(db, me.id, req.token!)
    live.dropUser(me.id)
    return { ok: true }
  })
}
