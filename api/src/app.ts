import cors from '@fastify/cors'
import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify'
import { ZodError } from 'zod'
import { type SessionUser, userForToken } from './auth.ts'
import type { Config } from './config.ts'
import type { DB } from './db.ts'
import { Live } from './live.ts'
import { authRoutes } from './routes/auth.ts'
import { dataRoutes } from './routes/data.ts'
import { userRoutes } from './routes/users.ts'

declare module 'fastify' {
  interface FastifyRequest {
    user: SessionUser | null
    token: string | null
  }
}

export class HttpError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export interface Ctx {
  db: DB
  config: Config
  live: Live
}

export function buildApp({ db, config }: { db: DB; config: Config }) {
  const ctx: Ctx = { db, config, live: new Live(db) }
  const app = Fastify({
    logger: config.NODE_ENV === 'test' ? false : { level: config.LOG_LEVEL },
    bodyLimit: 512 * 1024,
    trustProxy: false,
  })

  app.register(cors, {
    origin: (origin, cb) => {
      // Sin cabecera Origin (curl, healthcheck) no hay nada que comprobar.
      if (!origin || config.ALLOWED_ORIGINS.includes(origin.replace(/\/$/, ''))) cb(null, true)
      else cb(null, false)
    },
    methods: ['GET', 'POST', 'PATCH', 'DELETE'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    maxAge: 600,
  })

  app.decorateRequest('user', null)
  app.decorateRequest('token', null)

  app.addHook('onRequest', async (req) => {
    const header = req.headers.authorization
    if (header?.startsWith('Bearer ')) {
      const token = header.slice(7).trim()
      req.token = token
      req.user = userForToken(db, token)
    }
  })

  app.addHook('onSend', async (_req, reply) => {
    reply.header('Cache-Control', 'no-store')
    reply.header('X-Content-Type-Options', 'nosniff')
  })

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof ZodError) {
      return reply.status(400).send({ error: err.issues[0]?.message ?? 'Datos no válidos' })
    }
    if (err instanceof HttpError) return reply.status(err.status).send({ error: err.message })
    const status = (err as { statusCode?: number }).statusCode
    if (status && status < 500) return reply.status(status).send({ error: (err as Error).message })
    req.log.error(err)
    return reply.status(500).send({ error: 'Error interno' })
  })

  app.setNotFoundHandler((_req, reply) => reply.status(404).send({ error: 'No encontrado' }))

  app.get('/api/health', { logLevel: 'silent' }, async () => ({ ok: true }))

  app.register(async (scoped) => {
    authRoutes(scoped, ctx)
    userRoutes(scoped, ctx)
  })
  app.register(async (scoped) => dataRoutes(scoped, ctx))
  // Sin esto, el servidor esperaría a que se cerrasen las conexiones en directo.
  app.addHook('preClose', async () => ctx.live.closeAll())

  return app
}

export function requireUser(req: FastifyRequest): SessionUser {
  if (!req.user) throw new HttpError(401, 'Tienes que iniciar sesión')
  return req.user
}

export function requireAdmin(req: FastifyRequest): SessionUser {
  const user = requireUser(req)
  if (!user.is_admin) throw new HttpError(403, 'Solo un administrador puede hacer esto')
  return user
}

export function clientIp(req: FastifyRequest, config: Config): string {
  if (config.CLIENT_IP_HEADER) {
    const v = req.headers[config.CLIENT_IP_HEADER]
    const ip = (Array.isArray(v) ? v[0] : v)?.split(',')[0]?.trim()
    if (ip) return ip
  }
  return req.ip
}

export type Reply = FastifyReply
