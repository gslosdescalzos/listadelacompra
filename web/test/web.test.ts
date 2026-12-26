import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { buildWorkbook, colorFromFill, readList } from '../src/excel.ts'
import { applyDelta, withMarks } from '../src/delta.ts'
import { parseQuantity, remaining, remainingText } from '../src/quantity.ts'
import type { State } from '../src/types.ts'

test('entiende las cantidades del Excel', () => {
  const p = (s: string) => {
    const q = parseQuantity(s)
    return q && [q.min, q.max, q.unit]
  }
  assert.deepEqual(p('33L'), [33000, 33000, 'ml'])
  assert.deepEqual(p('2L - 4L'), [2000, 4000, 'ml'])
  assert.deepEqual(p('2,5Kg'), [2500, 2500, 'g'])
  assert.deepEqual(p('9 Uds'), [9, 9, 'ud'])
  assert.deepEqual(p('172 - 188 rebanadas'), [172, 188, 'rebanada'])
  assert.deepEqual(p('67 panes '), [67, 67, 'pan'])
  assert.deepEqual(p('1.500 g'), [1500, 1500, 'g'])
  assert.deepEqual(p('500 ml - 1 L'), [500, 1000, 'ml'])
  assert.equal(p('un poco'), null)
  assert.equal(p(''), null)
  assert.equal(p('2 kg - 3 L'), null)
})

test('lo que falta es lo necesario menos lo que hay, sin bajar de cero', () => {
  const r = (need: string, have?: string) => {
    const x = remaining(need, have)
    return 'text' in x ? x.text : x.status
  }
  assert.equal(r('33L'), '33L')
  assert.equal(r('33L', '5L'), '28 L')
  assert.equal(r('33L', '5'), '28 L')
  assert.equal(r('2L', '500 ml'), '1,5 L')
  assert.equal(r('1Kg', '750 g'), '250 g')
  assert.equal(r('2L - 4L', '3L'), '0 - 1 L')
  assert.equal(r('172 - 188 rebanadas', '20 rebanadas'), '152 - 168 rebanadas')
  assert.equal(r('4 botes', '1 bote'), '3 botes')
  assert.equal(r('9 Uds', '9'), 'cubierto')
  assert.equal(r('9 Uds', '12 uds'), 'cubierto')
  assert.equal(r('9 Uds', '0'), '9 Uds')
  assert.equal(r('9Kg', '2 paquetes'), 'revisar')
  assert.equal(r('', '1 bote'), 'revisar')
  assert.equal(remainingText('9 Uds', '12'), 'Nada')
})

test('colores pastel de las celdas', () => {
  const f = (argb: string) => colorFromFill({ type: 'pattern', pattern: 'solid', fgColor: { argb } })
  assert.equal(f('FFFFF2CC'), 'amarillo')
  assert.equal(f('FFFFFF00'), 'amarillo')
  assert.equal(f('FFF4CCCC'), 'rojo')
  assert.equal(f('FFFF0000'), 'rojo')
  assert.equal(f('FFD9EAD3'), '')
  assert.equal(f('FFFFFFFF'), '')
  assert.equal(f('FFD9D9D9'), '')
})

const state: State = {
  rev: 1,
  items: [
    { id: 1, key: 'leche', name: 'Leche', quantity: '33L', note: 'Ver receta', color: 'rojo', bought: false, sort: 1 },
    { id: 2, key: 'pan', name: 'Pan', quantity: '', note: '', color: '', bought: true, sort: 2 },
  ],
  inventory: [{ id: 1, key: 'leche', name: 'Leche', quantity: '5L', note: '' }],
  menus: [{ id: 1, name: 'Navidad 26/27', start_date: '2026-12-27', days: 4, people: [{ name: 'Lobatos', count: 9 }], alerts: [{ name: 'Gluten', count: 1, color: 'amarillo' }] }],
  dishes: [{ id: 1, menu_id: 1, day: 0, meal: 'cena', name: 'Sopa', note: '', color: 'rojo' }],
}

test('lo marcado sin conexión se ve aunque lleguen otros cambios', () => {
  const next = applyDelta(state, { rev: 2, items: { set: [{ ...state.items[0]!, quantity: '40L' }], del: [2] } })
  const seen = withMarks(next, { 1: true, 99: true })
  assert.deepEqual(seen.items.map((i) => [i.quantity, i.bought]), [['40L', true]])
  assert.equal(next.items[0]!.bought, false)
})

test('lo exportado se puede volver a importar igual', async () => {
  assert.deepEqual(await readList(await buildWorkbook(state)), [
    { name: 'Leche', quantity: '33L', note: 'Ver receta', have: '5L', color: 'rojo', bought: false },
    { name: 'Pan', quantity: '', note: '', have: undefined, color: '', bought: true },
  ])
})

// El Excel original no está en el repositorio: EXCEL=ruta npm test
test('el Excel original', { skip: !process.env.EXCEL }, async () => {
  const file = readFileSync(process.env.EXCEL!)
  const rows = await readList(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer)
  assert.equal(rows.length, 59)
  assert.deepEqual(rows[0], { name: 'Leche', quantity: '33L', note: 'VER RECETA PURE PARA AÑADIR LECHE', have: undefined })
  assert.equal(rows.filter((r) => r.color).length, 0)
})
