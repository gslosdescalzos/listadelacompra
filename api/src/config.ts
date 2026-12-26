import { z } from 'zod'

const list = (v: string) =>
  v
    .split(',')
    .map((s) => s.trim().replace(/\/$/, ''))
    .filter(Boolean)

const schema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  HOST: z.string().default('0.0.0.0'),
  PORT: z.coerce.number().int().default(8080),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  /** Fichero SQLite. En Docker vive en el volumen /data. */
  DB_FILE: z.string().default('./data/lista.db'),
  /**
   * Orígenes del front que pueden llamar a la API (separados por comas), p. ej.
   * https://listacompra.gslosdescalzos.com,http://localhost:5173
   */
  ALLOWED_ORIGINS: z.string().default('http://localhost:5173,http://127.0.0.1:5173').transform(list),
  /** Duración de la sesión en horas (por defecto, 30 días). */
  SESSION_HOURS: z.coerce.number().int().positive().default(24 * 30),
  /**
   * Cabecera con la IP real del cliente: `cf-connecting-ip` detrás de un túnel de Cloudflare,
   * `x-real-ip` detrás de Traefik. Vacía = la IP de la conexión. Solo para limitar intentos de login.
   */
  CLIENT_IP_HEADER: z.string().trim().toLowerCase().default(''),
  /**
   * Usuarios que se crean al arrancar si aún no existen, separados por comas: `carlos:contraseña,ana:otra`.
   * El primero es administrador (puede crear y desactivar usuarios). Una vez creados, ya puedes quitarlo.
   */
  INITIAL_USERS: z.string().default(''),
})

export type Config = z.infer<typeof schema>

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = schema.safeParse(env)
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n')
    throw new Error(`Configuración no válida:\n${lines}`)
  }
  return parsed.data
}
