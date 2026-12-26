// Cambios en directo por SSE (Server-Sent Events).
//
// Cada cambio sube la revisión y se envía a todos SOLO lo que ha cambiado, así que nadie tiene que
// volver a pedir la lista ni preguntar cada pocos segundos. Al conectar se manda la revisión actual:
// si el navegador ya la tiene, no pide nada más; si no, pide /api/state una vez.
import type { ServerResponse } from 'node:http'
import { type DB, tx } from './db.ts'

export type Table = 'items' | 'inventory' | 'menus' | 'dishes'
export interface Change {
  set: Map<number, unknown>
  del: Set<number>
}

export class Delta {
  tables = new Map<Table, Change>()
  private table(t: Table) {
    let c = this.tables.get(t)
    if (!c) this.tables.set(t, (c = { set: new Map(), del: new Set() }))
    return c
  }
  set(t: Table, row: { id: number }) {
    this.table(t).set.set(row.id, row)
  }
  del(t: Table, id: number) {
    const c = this.table(t)
    c.set.delete(id)
    c.del.add(id)
  }
}

export type DeltaJson = { rev: number } & Partial<Record<Table, { set: unknown[]; del: number[] }>>

interface Client {
  res: ServerResponse
  userId: number
  timer: NodeJS.Timeout
}

const HEARTBEAT_MS = 25_000
// Traefik corta cualquier respuesta a los 300 s: la cerramos antes nosotros y el navegador vuelve a conectar.
const MAX_AGE_MS = 230_000
const MAX_CLIENTS = 200
const MAX_PER_USER = 40
const MAX_PENDING_BYTES = 512 * 1024

export class Live {
  private clients = new Set<Client>()
  private heartbeat: NodeJS.Timeout | null = null
  private db: DB
  constructor(db: DB) {
    this.db = db
  }

  get size() {
    return this.clients.size
  }

  rev(): number {
    return (this.db.prepare('SELECT rev FROM revision').get() as { rev: number }).rev
  }

  /** Ejecuta un cambio en una transacción, sube la revisión y avisa a todos. */
  commit(fn: (d: Delta) => void): DeltaJson {
    const delta = new Delta()
    const rev = tx(this.db, () => {
      fn(delta)
      if (!delta.tables.size) return this.rev()
      return (this.db.prepare('UPDATE revision SET rev = rev + 1 RETURNING rev').get() as { rev: number }).rev
    })
    const json: DeltaJson = { rev }
    for (const [t, c] of delta.tables) json[t] = { set: [...c.set.values()], del: [...c.del] }
    if (delta.tables.size) this.broadcast(`event: change\ndata: ${JSON.stringify(json)}\n\n`)
    return json
  }

  add(res: ServerResponse, userId: number) {
    const mine = [...this.clients].filter((c) => c.userId === userId)
    if (mine.length >= MAX_PER_USER) this.drop(mine[0]!)
    if (this.clients.size >= MAX_CLIENTS) this.drop(this.clients.values().next().value!)
    const client: Client = {
      res,
      userId,
      // Un poco de azar para que no vuelvan a conectar todos a la vez.
      timer: setTimeout(() => this.drop(client), MAX_AGE_MS + Math.random() * 40_000),
    }
    this.clients.add(client)
    res.on('close', () => this.forget(client))
    res.on('error', () => this.forget(client))
    res.write(`event: hello\ndata: ${JSON.stringify({ rev: this.rev() })}\n\n`)
    this.heartbeat ??= setInterval(() => this.broadcast(': \n\n'), HEARTBEAT_MS)
  }

  /** Tras cambiar una contraseña o desactivar a alguien: al reconectar se vuelve a comprobar la sesión. */
  dropUser(userId: number) {
    for (const c of [...this.clients]) if (c.userId === userId) this.drop(c)
  }

  closeAll() {
    for (const c of [...this.clients]) this.drop(c)
  }

  private broadcast(chunk: string) {
    for (const c of [...this.clients]) {
      // Un móvil sin cobertura no debe acumular memoria en el servidor.
      if (c.res.writableLength > MAX_PENDING_BYTES) {
        this.forget(c)
        c.res.destroy()
      } else c.res.write(chunk)
    }
  }

  private drop(c: Client) {
    this.forget(c)
    c.res.end()
  }

  private forget(c: Client) {
    clearTimeout(c.timer)
    this.clients.delete(c)
    if (!this.clients.size && this.heartbeat) {
      clearInterval(this.heartbeat)
      this.heartbeat = null
    }
  }
}
