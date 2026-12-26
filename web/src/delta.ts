import type { Delta, Item, State, Table } from './types.ts'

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

/** Pone encima las marcas de «comprado» que aún no ha recibido el servidor. */
export const withMarks = (state: State, m: Record<number, boolean>): State =>
  Object.keys(m).length ? { ...state, items: state.items.map((i): Item => (m[i.id] === undefined ? i : { ...i, bought: m[i.id]! })) } : state
