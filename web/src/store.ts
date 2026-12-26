// Estado compartido y conexión en directo.
//
// Se pide todo una vez (/state) y después el servidor manda solo lo que cambia. Cada cambio lleva un
// número de revisión: si llegan seguidos se aplican; si falta alguno, se vuelve a pedir todo. Con la
// pestaña en segundo plano se corta la conexión, y al volver se recupera lo que haya cambiado.
import { useSyncExternalStore } from 'react'
import { API_URL, ApiError, api, getToken, unauthorized } from './api.ts'
import type { Delta, State, Table } from './types.ts'

export type Status = 'conectando' | 'en directo' | 'sin conexión'
interface Snapshot {
  data: State | null
  status: Status
}

let snap: Snapshot = { data: null, status: 'conectando' }
const listeners = new Set<() => void>()
const update = (p: Partial<Snapshot>) => {
  snap = { ...snap, ...p }
  for (const l of listeners) l()
}
export const useStore = () =>
  useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => snap,
  )

const TABLES: Table[] = ['items', 'inventory', 'menus', 'dishes']

export function applyDelta(state: State, delta: Delta): State {
  const next = { ...state, rev: delta.rev } as Record<string, unknown>
  for (const t of TABLES) {
    const change = delta[t]
    if (!change) continue
    const rows = new Map<number, unknown>((state[t] as { id: number }[]).map((r) => [r.id, r]))
    for (const id of change.del) rows.delete(id)
    for (const r of change.set) rows.set(r.id, r)
    next[t] = [...rows.values()]
  }
  return next as unknown as State
}

const pending = new Map<number, Delta>()
let gapTimer: ReturnType<typeof setTimeout> | undefined

/** Vale para la respuesta de un cambio propio y para los avisos del servidor: los repetidos se ignoran. */
export function receive(delta: Delta) {
  let data = snap.data
  if (!data || delta.rev <= data.rev) return
  pending.set(delta.rev, delta)
  for (let d = pending.get(data.rev + 1); d; d = pending.get(data.rev + 1)) {
    pending.delete(d.rev)
    data = applyDelta(data, d)
  }
  if (data !== snap.data) update({ data })
  clearTimeout(gapTimer)
  if (pending.size) gapTimer = setTimeout(() => void refresh().catch(() => {}), 800)
}

let refreshing: Promise<void> | null = null
function refresh(): Promise<void> {
  refreshing ??= api
    .state()
    .then((fresh) => {
      for (const rev of pending.keys()) if (rev <= fresh.rev) pending.delete(rev)
      update({ data: fresh })
      const rest = [...pending.values()]
      pending.clear()
      rest.forEach(receive)
    })
    .finally(() => (refreshing = null))
  return refreshing
}

let abort: AbortController | null = null
let retryTimer: ReturnType<typeof setTimeout> | undefined
let hideTimer: ReturnType<typeof setTimeout> | undefined
let running = false
let fails = 0

async function connect() {
  clearTimeout(retryTimer)
  if (!running || abort) return
  const ctl = (abort = new AbortController())
  // El servidor da señales cada 25 s; si pasa un minuto en silencio, la conexión está muerta.
  let watchdog = setTimeout(() => ctl.abort(), 60_000)
  let opened = false
  try {
    const res = await fetch(`${API_URL}/events`, { headers: { Authorization: `Bearer ${getToken()}` }, signal: ctl.signal, cache: 'no-store' })
    if (res.status === 401) return unauthorized()
    if (!res.ok || !res.body) throw new ApiError(res.status, 'Sin conexión')
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
    let buf = ''
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      clearTimeout(watchdog)
      watchdog = setTimeout(() => ctl.abort(), 60_000)
      buf += value
      let i: number
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const msg = /^event: (\w+)\ndata: (.*)$/.exec(buf.slice(0, i))
        buf = buf.slice(i + 2)
        if (!msg) continue
        const data = JSON.parse(msg[2]!)
        if (msg[1] === 'hello') {
          if (snap.data?.rev !== data.rev) await refresh()
          opened = true
          fails = 0
          update({ status: 'en directo' })
        } else if (msg[1] === 'change') receive(data)
      }
    }
  } catch {
    // Sin red o servidor parado: se reintenta abajo.
  } finally {
    clearTimeout(watchdog)
    if (abort === ctl) abort = null
  }
  if (!running || abort || (document.hidden && ctl.signal.aborted)) return
  if (!opened) {
    fails++
    update({ status: 'sin conexión' })
  }
  // Cierre normal (cada 4 minutos): vuelve enseguida. Con fallos: cada vez espera más, hasta 30 s.
  retryTimer = setTimeout(connect, opened ? 300 + Math.random() * 700 : Math.min(30_000, 1000 * 2 ** fails) * (0.7 + Math.random() * 0.6))
}

function disconnect() {
  clearTimeout(retryTimer)
  const a = abort
  abort = null
  a?.abort()
}

function onVisibility() {
  clearTimeout(hideTimer)
  if (document.hidden) hideTimer = setTimeout(disconnect, 20_000)
  else void connect()
}
function onOnline() {
  fails = 0
  disconnect()
  void connect()
}

export function start() {
  if (running) return
  running = true
  fails = 0
  update({ data: null, status: 'conectando' })
  document.addEventListener('visibilitychange', onVisibility)
  addEventListener('online', onOnline)
  void connect()
}

export function stop() {
  running = false
  clearTimeout(hideTimer)
  clearTimeout(gapTimer)
  pending.clear()
  disconnect()
  document.removeEventListener('visibilitychange', onVisibility)
  removeEventListener('online', onOnline)
  update({ data: null, status: 'conectando' })
}
