import { createHash, randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from 'node:crypto'
import type { DB } from './db.ts'

// scrypt viene con Node: sin dependencias nativas, funciona igual en x86 y en la Raspberry Pi (ARM).
const N = 2 ** 15
const PARAMS: ScryptOptions = { N, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }
const KEYLEN = 32

function scryptAsync(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scrypt(password.normalize('NFKC'), salt, KEYLEN, PARAMS, (err, key) => (err ? reject(err) : resolve(key))),
  )
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16)
  const key = await scryptAsync(password, salt)
  return `scrypt$${N}$${salt.toString('base64')}$${key.toString('base64')}`
}

let dummy: Promise<string> | null = null

/** Comprueba también con usuarios que no existen, para que el tiempo de respuesta no diga cuáles hay. */
export async function verifyPassword(stored: string | null, password: string): Promise<boolean> {
  if (!stored) {
    dummy ??= hashPassword('no-es-una-contraseña')
    await verifyPassword(await dummy, password)
    return false
  }
  const [alg, , saltB64, keyB64] = stored.split('$')
  if (alg !== 'scrypt' || !saltB64 || !keyB64) return false
  const expected = Buffer.from(keyB64, 'base64')
  const actual = await scryptAsync(password, Buffer.from(saltB64, 'base64'))
  return expected.length === actual.length && timingSafeEqual(expected, actual)
}

export function passwordProblem(password: string): string | null {
  if (password.length < 8) return 'La contraseña debe tener al menos 8 caracteres.'
  if (password.length > 200) return 'La contraseña es demasiado larga.'
  return null
}

export function usernameProblem(username: string): string | null {
  if (!/^[a-zA-Z0-9._@+-]{3,64}$/.test(username)) return 'El usuario debe tener de 3 a 64 letras, números, puntos o guiones, o ser un correo (sin espacios ni tildes).'
  return null
}

// --- Sesiones: token aleatorio que el front guarda y envía como "Authorization: Bearer ...".
// En la base de datos solo se guarda su hash.

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex')

export function createSession(db: DB, userId: number, hours: number): string {
  const token = randomBytes(32).toString('base64url')
  const expires = new Date(Date.now() + hours * 3600_000).toISOString()
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(sha256(token), userId, expires)
  db.prepare("DELETE FROM sessions WHERE expires_at < strftime('%Y-%m-%dT%H:%M:%fZ','now')").run()
  return token
}

export interface SessionUser {
  id: number
  username: string
  display_name: string
  is_admin: boolean
}

export function userForToken(db: DB, token: string): SessionUser | null {
  const row = db
    .prepare(
      `SELECT u.id, u.username, u.display_name, u.is_admin
         FROM sessions s JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = ? AND u.active = 1 AND s.expires_at > strftime('%Y-%m-%dT%H:%M:%fZ','now')`,
    )
    .get(sha256(token)) as { id: number; username: string; display_name: string; is_admin: number } | undefined
  return row ? { ...row, is_admin: row.is_admin === 1 } : null
}

export function deleteSession(db: DB, token: string) {
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token))
}

export function deleteOtherSessions(db: DB, userId: number, keepToken: string) {
  db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').run(userId, sha256(keepToken))
}

// --- Usuarios

export async function createUser(
  db: DB,
  input: { username: string; password: string; displayName?: string; isAdmin?: boolean },
): Promise<number> {
  const problem = usernameProblem(input.username) ?? passwordProblem(input.password)
  if (problem) throw new Error(problem)
  const hash = await hashPassword(input.password)
  const res = db
    .prepare('INSERT INTO users (username, display_name, password_hash, is_admin) VALUES (?, ?, ?, ?)')
    .run(input.username, input.displayName?.trim() || input.username, hash, input.isAdmin ? 1 : 0)
  return Number(res.lastInsertRowid)
}

export function userExists(db: DB, username: string): boolean {
  return !!db.prepare('SELECT 1 FROM users WHERE username = ?').get(username)
}

/** `INITIAL_USERS=carlos:secreto,ana:otro` → crea los que falten. El primero que se crea en una base vacía es admin. */
export async function ensureInitialUsers(db: DB, spec: string, log: (msg: string) => void) {
  const entries = spec
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  for (const [i, entry] of entries.entries()) {
    const sep = entry.indexOf(':')
    if (sep < 1) throw new Error(`INITIAL_USERS: "${entry.split(':')[0]}" debe tener la forma usuario:contraseña`)
    const username = entry.slice(0, sep)
    const password = entry.slice(sep + 1)
    if (userExists(db, username)) continue
    const isFirst = !db.prepare('SELECT 1 FROM users').get()
    await createUser(db, { username, password, isAdmin: isFirst || i === 0 })
    log(`Usuario creado: ${username}${isFirst || i === 0 ? ' (administrador)' : ''}`)
  }
}

// --- Freno a los intentos de contraseña: 8 fallos por IP+usuario en 15 minutos bloquean 15 minutos.

const WINDOW_MS = 15 * 60_000
const MAX_FAILS = 8
const fails = new Map<string, { count: number; first: number }>()

export function isLockedOut(key: string): boolean {
  const f = fails.get(key)
  if (!f) return false
  if (Date.now() - f.first > WINDOW_MS) {
    fails.delete(key)
    return false
  }
  return f.count >= MAX_FAILS
}

export function recordFailure(key: string) {
  const f = fails.get(key)
  if (!f || Date.now() - f.first > WINDOW_MS) fails.set(key, { count: 1, first: Date.now() })
  else f.count++
  if (fails.size > 10_000) fails.clear()
}

export const clearFailures = (key: string) => fails.delete(key)
