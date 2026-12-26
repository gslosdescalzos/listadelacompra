// Leer y crear el Excel en el navegador: la Raspberry solo recibe y manda los datos ya limpios.
import type { CellValue, Fill, Worksheet } from 'exceljs'
import { nameKey, remainingText } from './quantity.ts'
import { COLOR_LABEL, MEALS, type Color, type ImportRow, type State } from './types.ts'

export const LIST_SHEET = 'Lista de la compra'

const loadExcel = async () => {
  const mod = await import('exceljs')
  return (mod.default ?? mod) as typeof import('exceljs')
}

type Field = 'name' | 'quantity' | 'note' | 'have' | 'color' | 'bought'
const HEADERS: Record<string, Field> = {
  item: 'name', items: 'name', producto: 'name', productos: 'name', articulo: 'name', nombre: 'name',
  cantidad: 'quantity', necesario: 'quantity', cantidades: 'quantity',
  descripcion: 'note', nota: 'note', notas: 'note', observaciones: 'note', comentarios: 'note',
  'ya tengo': 'have', 'ya hay': 'have', tengo: 'have', hay: 'have', inventario: 'have',
  aviso: 'color', color: 'color', alergias: 'color',
  comprado: 'bought',
}

function text(v: CellValue): string {
  if (v === null || v === undefined) return ''
  if (typeof v === 'number') return String(Math.round(v * 1000) / 1000).replace('.', ',')
  if (v instanceof Date) return v.toLocaleDateString('es-ES')
  if (typeof v === 'object') {
    if ('richText' in v) return v.richText.map((r) => r.text).join('').trim()
    if ('result' in v) return text(v.result as CellValue)
    if ('text' in v) return text(v.text as CellValue)
    return ''
  }
  return String(v).trim()
}

function colorFromText(s: string): Color {
  const k = nameKey(s)
  if (/alergia|rojo/.test(k)) return 'rojo'
  if (/intolerancia|amarillo/.test(k)) return 'amarillo'
  return ''
}

/** Si la celda está pintada de rojo o amarillo (también pastel), se toma como aviso. */
export function colorFromFill(fill: Fill | undefined): Color {
  if (fill?.type !== 'pattern' || fill.pattern !== 'solid') return ''
  const argb = fill.fgColor?.argb
  if (!argb || argb.length !== 8) return ''
  const [r, g, b] = [2, 4, 6].map((i) => parseInt(argb.slice(i, i + 2), 16)) as [number, number, number]
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  if (max - min < 25) return ''
  let hue = max === r ? ((g - b) / (max - min)) * 60 : max === g ? 120 + ((b - r) / (max - min)) * 60 : 240 + ((r - g) / (max - min)) * 60
  if (hue < 0) hue += 360
  if (hue >= 38 && hue <= 70) return 'amarillo'
  if (hue <= 15 || hue >= 345) return 'rojo'
  return ''
}

function readSheet(ws: Worksheet): ImportRow[] | null {
  // La cabecera puede no estar en la primera fila.
  for (let h = 1; h <= Math.min(ws.rowCount, 20); h++) {
    const cols = new Map<Field, number>()
    ws.getRow(h).eachCell((cell, col) => {
      const f = HEADERS[nameKey(text(cell.value))]
      if (f && !cols.has(f)) cols.set(f, col)
    })
    if (!cols.has('name') || cols.size < 2) continue
    const rows: ImportRow[] = []
    for (let i = h + 1; i <= ws.rowCount; i++) {
      const row = ws.getRow(i)
      const get = (f: Field) => (cols.has(f) ? text(row.getCell(cols.get(f)!).value) : undefined)
      const name = get('name')
      if (!name) continue
      const bought = get('bought')
      const out: ImportRow = { name, quantity: get('quantity'), note: get('note'), have: get('have') || undefined }
      const aviso = get('color')
      const color = aviso === undefined ? colorFromFill(row.getCell(cols.get('name')!).fill) || undefined : colorFromText(aviso)
      if (color !== undefined) out.color = color
      if (bought !== undefined) out.bought = /^(si|x|1|true|verdadero|comprado)$/.test(nameKey(bought))
      rows.push(out)
    }
    return rows
  }
  return null
}

export async function readList(data: ArrayBuffer): Promise<ImportRow[]> {
  const Excel = await loadExcel()
  const wb = new Excel.Workbook()
  try {
    await wb.xlsx.load(data)
  } catch {
    throw new Error('No se puede leer el fichero. Tiene que ser un Excel .xlsx.')
  }
  // Solo la pestaña de la lista; las demás (como el menú) no se tocan.
  const named = wb.worksheets.find((w) => nameKey(w.name) === nameKey(LIST_SHEET))
  for (const ws of named ? [named] : wb.worksheets) {
    const rows = readSheet(ws)
    if (rows?.length) return rows
  }
  throw new Error(`No encuentro la lista: hace falta una pestaña «${LIST_SHEET}» con las columnas Item, Cantidad y Descripción.`)
}

const FILL: Record<Exclude<Color, ''>, string> = { amarillo: 'FFFFF2CC', rojo: 'FFF4CCCC' }
const solid = (argb: string): Fill => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } })
const thin = { style: 'thin' as const, color: { argb: 'FFBFBFBF' } }
const border = { top: thin, left: thin, bottom: thin, right: thin }

export const dayDate = (start: string, day: number) => {
  const d = new Date(`${start}T12:00:00`)
  d.setDate(d.getDate() + day)
  return d
}

export async function buildWorkbook(state: State): Promise<ArrayBuffer> {
  const Excel = await loadExcel()
  const wb = new Excel.Workbook()

  const ws = wb.addWorksheet(LIST_SHEET, { views: [{ state: 'frozen', ySplit: 1 }] })
  ws.columns = [32, 24, 44, 18, 24, 14, 11].map((width) => ({ width }))
  const head = ws.addRow(['Item', 'Cantidad', 'Descripción', 'Ya tengo', 'Comprar', 'Aviso', 'Comprado'])
  head.font = { bold: true }
  head.eachCell((c) => {
    c.fill = solid('FFD9D9D9')
    c.border = border
  })
  const have = new Map(state.inventory.map((s) => [s.key, s.quantity]))
  for (const it of [...state.items].sort((a, b) => a.sort - b.sort || a.id - b.id)) {
    const h = have.get(it.key)
    const row = ws.addRow([it.name, it.quantity, it.note, h ?? '', remainingText(it.quantity, h), it.color && COLOR_LABEL[it.color], it.bought ? 'Sí' : ''])
    row.eachCell({ includeEmpty: true }, (c) => {
      c.border = border
      c.alignment = { wrapText: true, vertical: 'top' }
      if (it.color) c.fill = solid(FILL[it.color])
    })
  }

  // El menú va en su propia pestaña, con el mismo formato que el Excel original.
  const used = new Set([nameKey(LIST_SHEET)])
  for (const m of [...state.menus].sort((a, b) => a.start_date.localeCompare(b.start_date))) {
    const base = `Menu ${m.name}`.replace(/[\\/?*[\]:]/g, ' ').slice(0, 27)
    let title = base
    for (let n = 2; used.has(nameKey(title)); n++) title = `${base} ${n}`
    used.add(nameKey(title))
    const s = wb.addWorksheet(title)
    s.getColumn(1).width = 18
    for (let d = 0; d < m.days; d++) s.getColumn(d + 2).width = 30
    s.mergeCells(1, 1, 1, m.days + 1)
    s.getCell(1, 1).value = m.name.toUpperCase()
    const grey = (r: number, c: number) => {
      const cell = s.getCell(r, c)
      cell.fill = solid('FFD9D9D9')
      cell.font = { bold: true }
      cell.alignment = { horizontal: 'center', vertical: 'middle' }
      cell.border = border
    }
    grey(1, 1)
    grey(2, 1)
    for (let d = 0; d < m.days; d++) {
      const date = dayDate(m.start_date, d)
      s.getCell(2, d + 2).value = `${date.toLocaleDateString('es-ES', { weekday: 'long' })} ${date.getDate()}`.toUpperCase()
      grey(2, d + 2)
    }
    MEALS.forEach((meal, i) => {
      s.getCell(i + 3, 1).value = meal.label.toUpperCase()
      grey(i + 3, 1)
      let lines = 1
      for (let d = 0; d < m.days; d++) {
        const dishes = state.dishes.filter((x) => x.menu_id === m.id && x.day === d && x.meal === meal.id).sort((a, b) => a.id - b.id)
        const cell = s.getCell(i + 3, d + 2)
        cell.value = dishes.map((x) => x.name + (x.color ? ` (${COLOR_LABEL[x.color].toLowerCase()}${x.note ? `: ${x.note}` : ''})` : x.note ? ` (${x.note})` : '')).join('\n\n')
        cell.alignment = { wrapText: true, vertical: 'middle', horizontal: 'center' }
        cell.border = border
        const worst = dishes.some((x) => x.color === 'rojo') ? 'rojo' : dishes.some((x) => x.color === 'amarillo') ? 'amarillo' : ''
        if (worst) cell.fill = solid(FILL[worst])
        lines = Math.max(lines, dishes.length * 3)
      }
      s.getRow(i + 3).height = lines * 15 + 10
    })
    let r = 9
    s.getCell(r, 1).value = 'TOTAL PERSONAS'
    grey(r, 1)
    grey(r, 2)
    s.getCell(r, 4).value = 'INTOLERANCIAS Y ALERGIAS'
    s.getCell(r, 4).font = { bold: true }
    m.people.forEach((p, i) => (s.getRow(r + 1 + i).getCell(1).value = p.name) && (s.getRow(r + 1 + i).getCell(2).value = p.count))
    m.alerts.forEach((a, i) => {
      const c = s.getCell(r + 1 + i, 4)
      c.value = a.name + (a.count ? `: ${a.count}` : '')
      if (a.color) c.fill = solid(FILL[a.color])
    })
    r += m.people.length + 1
    s.getCell(r, 1).value = 'TOTAL'
    s.getCell(r, 2).value = m.people.reduce((n, p) => n + p.count, 0)
    grey(r, 1)
    grey(r, 2)
  }
  return (await wb.xlsx.writeBuffer()) as ArrayBuffer
}

/** Descarga el Excel. Donde se puede compartir, devuelve la función que abre la hoja de compartir. */
export async function downloadExcel(state: State): Promise<(() => Promise<void>) | undefined> {
  const blob = new Blob([await buildWorkbook(state)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  const name = `Lista de la compra ${new Date().toLocaleDateString('sv')}.xlsx`
  // En el iPhone y el iPad, la hoja de compartir: guardar en Archivos, mandarlo por WhatsApp…
  const file = new File([blob], name, { type: blob.type })
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) return () => navigator.share({ files: [file] })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
  return undefined
}
