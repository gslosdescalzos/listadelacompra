// Las cantidades se escriben como en el Excel («33L», «2L - 4L», «172 - 188 rebanadas»).
// Aquí se entienden para restar lo que ya hay a lo que hace falta.

export interface Quantity {
  min: number
  max: number
  /** Unidad para comparar: ml, g, ud o la palabra escrita («bote»). */
  unit: string
  /** Lo que se escribió, para enseñarlo igual. */
  label: string
}

/** Misma regla que en la API: sin tildes, ni mayúsculas, ni espacios de más. */
export const nameKey = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()

const KNOWN: Record<string, [string, number]> = {
  l: ['ml', 1000], lt: ['ml', 1000], lts: ['ml', 1000], litro: ['ml', 1000], litros: ['ml', 1000],
  cl: ['ml', 10], ml: ['ml', 1], mililitro: ['ml', 1], mililitros: ['ml', 1],
  kg: ['g', 1000], kgs: ['g', 1000], kilo: ['g', 1000], kilos: ['g', 1000],
  g: ['g', 1], gr: ['g', 1], grs: ['g', 1], gramo: ['g', 1], gramos: ['g', 1],
  '': ['ud', 1], u: ['ud', 1], ud: ['ud', 1], uds: ['ud', 1], unidad: ['ud', 1], unidades: ['ud', 1],
}

const NUM = String.raw`\d+(?:[.,]\d+)*`
const RE = new RegExp(String.raw`^(${NUM})\s*([^\d\s-][^\d-]*?)?\s*(?:(?:-|–|a)\s*(${NUM})\s*(\D*))?$`, 'iu')

function toNumber(s: string): number {
  if (/^\d{1,3}(\.\d{3})+$/.test(s)) return Number(s.replaceAll('.', '')) // 1.500
  return Number(s.replace(',', '.'))
}

function unitOf(text: string): [string, number] {
  const u = nameKey(text).replace(/\.$/, '')
  if (Object.hasOwn(KNOWN, u)) return KNOWN[u]!
  // «botes» y «bote», «panes» y «pan» son lo mismo.
  return [u.split(' ').map((w) => w.replace(/s$/, '').replace(/e$/, '')).join(' '), 1]
}

export function parseQuantity(text: string): Quantity | null {
  const m = RE.exec(text.trim())
  if (!m) return null
  const [, a, unitA = '', b, unitB = ''] = m
  const label = (b ? unitB || unitA : unitA).trim()
  const [unit, factorB] = unitOf(label)
  const [ua, factorA] = b && unitA ? unitOf(unitA) : [unit, factorB]
  if (ua !== unit) return null
  const min = toNumber(a!) * factorA
  const max = b ? toNumber(b) * factorB : min
  if (!Number.isFinite(min) || !Number.isFinite(max)) return null
  return { min: Math.min(min, max), max: Math.max(min, max), unit, label }
}

const fmt = (n: number) => (Math.round(n * 1000) / 1000).toLocaleString('es-ES', { useGrouping: false, maximumFractionDigits: 3 })

function format(min: number, max: number, q: Quantity): string {
  let unit = q.label
  let div = 1
  if (q.unit === 'ml' || q.unit === 'g') {
    const big = max >= 1000
    div = big ? 1000 : 1
    unit = q.unit === 'ml' ? (big ? 'L' : 'ml') : big ? 'kg' : 'g'
  } else if (q.unit === 'ud') unit = 'uds'
  const n = min === max ? fmt(max / div) : `${fmt(min / div)} - ${fmt(max / div)}`
  if (q.unit === 'ud' && max === 1) unit = 'ud'
  return `${n} ${unit}`.trim()
}

export type Remaining =
  | { status: 'todo'; text: string } // no hay nada: comprar lo que pone
  | { status: 'parte'; text: string } // falta esta cantidad
  | { status: 'cubierto' } // ya hay suficiente
  | { status: 'revisar' } // hay algo, pero no se puede restar

/** Lo que falta por comprar: lo necesario menos lo que ya hay, sin bajar de cero. */
export function remaining(need: string, have: string | undefined): Remaining {
  if (!have?.trim()) return { status: 'todo', text: need }
  const n = parseQuantity(need)
  let h = parseQuantity(have)
  if (!n || !h) return { status: 'revisar' }
  // «5» a secas se entiende en la unidad de lo que hace falta.
  if (!h.label && n.label) {
    const f = unitOf(n.label)[1]
    h = { ...h, unit: n.unit, min: h.min * f, max: h.max * f }
  }
  if (h.unit !== n.unit) return { status: 'revisar' }
  if (h.max === 0) return { status: 'todo', text: need }
  // Si no se sabe seguro cuánto hay («2 - 3 L»), se cuenta lo mínimo para no quedarse corto.
  const max = Math.max(0, n.max - h.min)
  const min = Math.max(0, n.min - h.min)
  if (max < 1e-9) return { status: 'cubierto' }
  return { status: 'parte', text: format(min, max, n) }
}

/** Texto de la columna «Comprar» del Excel. */
export function remainingText(need: string, have: string | undefined): string {
  const r = remaining(need, have)
  if (r.status === 'cubierto') return 'Nada'
  if (r.status === 'revisar') return `Revisar (${need || 'sin cantidad'}, hay ${have})`
  return r.text
}
