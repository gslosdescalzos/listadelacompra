// Estado compartido y conexión en directo.
//
// Se pide todo una vez (/state) y después el servidor manda solo lo que cambia. Cada cambio lleva un
// número de revisión: si llegan seguidos se aplican; si falta alguno, se vuelve a pedir todo. Con la
// pestaña en segundo plano se corta la conexión, y al volver se recupera lo que haya cambiado.
//
// Pensado para el súper con mala cobertura: la última copia se guarda en el móvil y lo que se marca como
// comprado sin conexión se queda apuntado y se manda solo al volver.
import { useSyncExternalStore } from 'react'
import { API_URL, ApiError, api, getToken, unauthorized } from './api.ts'
import { applyDelta, withMarks } from './delta.ts'
import type { Delta, State } from './types.ts'

export type Status = 'conectando' | 'en directo' | 'sin conexión'
interface Snapshot {
  data: State | null
  status: Status
  /** Marcas de «comprado» que aún no han llegado al servidor. */
  unsent: number
}

let snap: Snapshot = { data: null, status: 'conectando', unsent: 0 }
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

const STATE_KEY = 'listacompra.state'
const MARKS_KEY = 'listacompra.marks'

const load = <T>(key: string): T | null => {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null') as T | null
  } catch {
    return null
  }
}
const store = (key: string, value: unknown) => {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Sin espacio o en privado: se sigue sin copia.
  }
}

/** Lo que dice el servidor, sin las marcas pendientes de enviar. */
let raw: State | null = null
let marks: Record<number, boolean> = load(MARKS_KEY) ?? {}
let cacheTimer: ReturnType<typeof setTimeout> | undefined

function publish(next: State | null = raw) {
  if (next && next !== raw) {
    clearTimeout(cacheTimer)
    cacheTimer = setTimeout(() => store(STATE_KEY, raw), 400)
  }
  raw = next
  update({ data: raw && withMarks(raw, marks), unsent: Object.keys(marks).length })
}

export function setBought(id: number, bought: boolean) {
  marks = { ...marks, [id]: bought }
  store(MARKS_KEY, marks)
  publish()
  void flush()
}

let flushing = false
let flushTimer: ReturnType<typeof setTimeout> | undefined
async function flush() {
  if (flushing) return
  flushing = true
  clearTimeout(flushTimer)
  try {
    for (let id: number; (id = Number(Object.keys(marks)[0])); ) {
      const bought = marks[id]!
      try {
        receive(await api.updateItem(id, { bought }))
      } catch (e) {
        const status = (e as ApiError).status
        if (status === 401) return
        if (!status || status === 429 || status >= 500) {
          if (running) flushTimer = setTimeout(flush, 5000)
          return
        }
        // El producto ya no existe: no hay nada que marcar.
      }
      if (marks[id] === bought) {
        const { [id]: _, ...rest } = marks
        marks = rest
        store(MARKS_KEY, marks)
      }
      publish()
    }
  } finally {
    flushing = false
  }
}

const pending = new Map<number, Delta>()
let gapTimer: ReturnType<typeof setTimeout> | undefined

/** Vale para la respuesta de un cambio propio y para los avisos del servidor: los repetidos se ignoran. */
export function receive(delta: Delta) {
  let data = raw
  if (!data || delta.rev <= data.rev) return
  pending.set(delta.rev, delta)
  for (let d = pending.get(data.rev + 1); d; d = pending.get(data.rev + 1)) {
    pending.delete(d.rev)
    data = applyDelta(data, d)
  }
  if (data !== raw) publish(data)
  clearTimeout(gapTimer)
  if (pending.size) gapTimer = setTimeout(() => void refresh().catch(() => {}), 800)
}

let refreshing: Promise<void> | null = null
function refresh(): Promise<void> {
  refreshing ??= api
    .state()
    .then((fresh) => {
      for (const rev of pending.keys()) if (rev <= fresh.rev) pending.delete(rev)
      publish(fresh)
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
let lastSeen = 0
let fails = 0

async function connect() {
  clearTimeout(retryTimer)
  if (!running || abort) return
  const ctl = (abort = new AbortController())
  // El servidor da señales cada 25 s; si pasa un minuto en silencio, la conexión está muerta.
  let watchdog = setTimeout(() => ctl.abort(), 60_000)
  lastSeen = Date.now()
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
      lastSeen = Date.now()
      buf += value
      let i: number
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const msg = /^event: (\w+)\ndata: (.*)$/.exec(buf.slice(0, i))
        buf = buf.slice(i + 2)
        if (!msg) continue
        const data = JSON.parse(msg[2]!)
        if (msg[1] === 'hello') {
          if (raw?.rev !== data.rev) await refresh()
          opened = true
          fails = 0
          update({ status: 'en directo' })
          void flush()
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
  else resume()
}
/**
 * iOS congela la página al bloquear el móvil o cambiar de app, y la conexión puede quedarse muerta sin avisar.
 * Si hace más de lo que tarda una señal del servidor que no llega nada, se abre otra.
 */
function resume() {
  if (Date.now() - lastSeen > 26_000) disconnect()
  fails = 0
  void connect()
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
  update({ status: 'conectando' })
  publish(load<State>(STATE_KEY))
  document.addEventListener('visibilitychange', onVisibility)
  addEventListener('pageshow', resume)
  addEventListener('online', onOnline)
  void connect()
}

/** Al cerrar sesión se borra la copia del móvil. Las marcas sin enviar solo se pierden si la cierra la persona. */
export function stop(forget: boolean) {
  running = false
  clearTimeout(hideTimer)
  clearTimeout(gapTimer)
  clearTimeout(flushTimer)
  clearTimeout(cacheTimer)
  pending.clear()
  localStorage.removeItem(STATE_KEY)
  if (forget) {
    marks = {}
    localStorage.removeItem(MARKS_KEY)
  }
  disconnect()
  document.removeEventListener('visibilitychange', onVisibility)
  removeEventListener('online', onOnline)
  removeEventListener('pageshow', resume)
  raw = null
  update({ data: null, status: 'conectando' })
}
