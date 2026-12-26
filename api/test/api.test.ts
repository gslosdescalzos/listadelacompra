import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import { buildApp } from '../src/app.ts'
import { ensureInitialUsers } from '../src/auth.ts'
import { loadConfig } from '../src/config.ts'
import { openDb } from '../src/db.ts'

const ORIGIN = 'https://listacompra.gslosdescalzos.com'
const config = loadConfig({ NODE_ENV: 'test', ALLOWED_ORIGINS: ORIGIN })
const db = openDb(':memory:')
const app = buildApp({ db, config })
let token = ''
let base = ''

type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE'
const call = async (method: Method, url: string, payload?: object, t = token) => {
  const res = await app.inject({ method, url: `/api${url}`, headers: { authorization: `Bearer ${t}` }, payload })
  return { status: res.statusCode, body: res.json() }
}
const state = async () => (await call('GET', '/state')).body
const login = async (username: string, password: string) =>
  (await app.inject({ method: 'POST', url: '/api/auth/login', payload: { username, password } })).json().token as string

/** Abre la conexión en directo y va dando los eventos. */
async function listen(t = token) {
  const ctl = new AbortController()
  const res = await fetch(`${base}/api/events`, { headers: { authorization: `Bearer ${t}`, origin: ORIGIN }, signal: ctl.signal })
  const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader()
  let buf = ''
  const next = async (): Promise<{ event: string; data: any } | null> => {
    for (;;) {
      const i = buf.indexOf('\n\n')
      if (i >= 0) {
        const msg = buf.slice(0, i)
        buf = buf.slice(i + 2)
        const m = /^event: (.*)\ndata: (.*)$/.exec(msg)
        if (m) return { event: m[1]!, data: JSON.parse(m[2]!) }
        continue
      }
      const { done, value } = await reader.read()
      if (done) return null
      buf += value
    }
  }
  return { res, next, close: () => ctl.abort() }
}

before(async () => {
  await ensureInitialUsers(db, 'carlos:contraseña-larga,ana:otra-clave-1', () => {})
  base = await app.listen({ host: '127.0.0.1', port: 0 })
  token = await login('carlos', 'contraseña-larga')
})
after(() => app.close())

describe('acceso', () => {
  test('todo pide sesión', async () => {
    for (const [m, u] of [['GET', '/state'], ['GET', '/events'], ['POST', '/items'], ['DELETE', '/items/1'], ['POST', '/items/import']] as const)
      assert.equal((await app.inject({ method: m, url: `/api${u}` })).statusCode, 401, u)
  })
  test('CORS solo para la web', async () => {
    const pre = (origin: string) =>
      app.inject({ method: 'OPTIONS', url: '/api/items', headers: { origin, 'access-control-request-method': 'POST' } })
    assert.equal((await pre(ORIGIN)).headers['access-control-allow-origin'], ORIGIN)
    assert.equal((await pre('https://evil.example')).headers['access-control-allow-origin'], undefined)
  })
})

test('el usuario puede ser un correo', async () => {
  const username = 'grupo@example.org'
  assert.equal((await call('POST', '/users', { username, password: 'clave-larga-1' })).status, 201)
  assert.ok(await login('Grupo@example.org', 'clave-larga-1'))
  assert.equal((await call('POST', '/users', { username: 'con espacio', password: 'clave-larga-1' })).status, 400)
})

describe('lista e inventario', () => {
  test('crear, editar, marcar y borrar', async () => {
    const add = await call('POST', '/items', { name: 'Leche', quantity: '33L', have: '5L', color: 'amarillo' })
    assert.equal(add.status, 201)
    const item = add.body.items.set[0]
    assert.equal(item.color, 'amarillo')
    assert.equal(add.body.inventory.set[0].quantity, '5L')

    assert.equal((await call('POST', '/items', { name: ' LÉCHE ' })).status, 409)
    assert.equal((await call('POST', '/items', { name: '  ' })).status, 400)
    assert.equal((await call('PATCH', `/items/${item.id}`, { color: 'verde' })).status, 400)

    const upd = await call('PATCH', `/items/${item.id}`, { bought: true })
    assert.equal(upd.body.items.set[0].bought, true)
    assert.equal(upd.body.items.set[0].quantity, '33L')
    assert.equal(upd.body.rev, add.body.rev + 1)

    // El inventario sigue al producto si cambia de nombre, y se quita al vaciarlo.
    const ren = await call('PATCH', `/items/${item.id}`, { name: 'Leche entera' })
    assert.equal(ren.body.inventory.set[0].key, 'leche entera')
    const none = await call('PATCH', `/items/${item.id}`, { have: '' })
    assert.equal(none.body.inventory.del.length, 1)

    assert.deepEqual((await call('DELETE', `/items/${item.id}`)).body.items.del, [item.id])
    assert.equal((await state()).items.length, 0)
    assert.equal((await call('PATCH', `/items/${item.id}`, { bought: true })).status, 404)
  })

  test('importar: actualizar conserva comprado y avisos; reemplazar quita lo que no viene', async () => {
    const imp = await call('POST', '/items/import', { mode: 'merge', rows: [{ name: 'Ñokis', quantity: '9Kg' }, { name: 'Pan' }, { name: 'pan' }] })
    assert.equal(imp.status, 200)
    let s = await state()
    assert.deepEqual(s.items.map((i: any) => i.name), ['Ñokis', 'Pan', 'pan (2)'])
    await call('PATCH', `/items/${s.items[0].id}`, { bought: true, color: 'rojo', have: '1Kg' })

    await call('POST', '/items/import', { mode: 'merge', rows: [{ name: 'ñokis', quantity: '10Kg' }, { name: 'Ajo' }] })
    s = await state()
    assert.equal(s.items.length, 4)
    assert.deepEqual([s.items[0].quantity, s.items[0].bought, s.items[0].color], ['10Kg', true, 'rojo'])

    const rep = await call('POST', '/items/import', { mode: 'replace', rows: [{ name: 'Ñokis', quantity: '3Kg' }] })
    assert.equal(rep.body.items.del.length, 4)
    s = await state()
    assert.deepEqual(s.items.map((i: any) => [i.name, i.color, i.bought]), [['Ñokis', 'rojo', false]])
    assert.equal(s.inventory.length, 1)
    assert.equal((await call('POST', '/items/import', { mode: 'replace', rows: [] })).status, 400)
  })

  test('acciones en bloque', async () => {
    const s = await state()
    await call('PATCH', `/items/${s.items[0].id}`, { bought: true })
    await call('POST', '/items/bulk', { action: 'uncheck' })
    assert.equal((await state()).items[0].bought, false)
    await call('POST', '/items/bulk', { action: 'clear' })
    assert.equal((await state()).items.length, 0)
  })

  test('inventario: productos que no están en la lista', async () => {
    const add = await call('POST', '/inventory', { name: 'Servilletas', quantity: '2 paquetes' })
    const row = add.body.inventory.set[0]
    assert.equal((await call('POST', '/inventory', { name: 'servilletas' })).status, 409)
    assert.equal((await call('PATCH', `/inventory/${row.id}`, { quantity: '1' })).body.inventory.set[0].quantity, '1')
    assert.deepEqual((await call('DELETE', `/inventory/${row.id}`)).body.inventory.del, [row.id])
  })
})

test('menú en calendario', async () => {
  const add = await call('POST', '/menus', {
    name: 'Navidad', start_date: '2026-12-27', days: 4, people: [{ name: 'Lobatos', count: 9 }], alerts: [{ name: 'Gluten', count: 1, color: 'amarillo' }],
  })
  const menu = add.body.menus.set[0]
  assert.equal(menu.people[0].count, 9)
  const d = await call('POST', `/menus/${menu.id}/dishes`, { dishes: [{ day: 3, meal: 'cena', name: 'Sopa' }, { day: 3, meal: 'cena', name: 'Pan', color: 'rojo' }] })
  assert.equal(d.body.dishes.set.length, 2)
  assert.equal((await call('POST', `/menus/${menu.id}/dishes`, { dishes: [{ day: 4, meal: 'cena', name: 'X' }] })).status, 400)
  assert.equal((await call('PATCH', `/menus/${menu.id}`, { days: 3 })).status, 409)
  const dish = d.body.dishes.set[0]
  assert.equal((await call('PATCH', `/dishes/${dish.id}`, { day: 0, color: 'amarillo' })).body.dishes.set[0].color, 'amarillo')
  const del = await call('DELETE', `/menus/${menu.id}`)
  assert.equal(del.body.dishes.del.length, 2)
  assert.deepEqual((await state()).dishes, [])
})

describe('en directo', () => {
  test('todos reciben solo lo que cambia, y la revisión al conectar', async () => {
    const [a, b] = await Promise.all([listen(), listen()])
    assert.equal(a.res.headers.get('access-control-allow-origin'), ORIGIN)
    assert.match(a.res.headers.get('content-type')!, /text\/event-stream/)
    const rev = (await state()).rev
    assert.deepEqual(await a.next(), { event: 'hello', data: { rev } })
    await b.next()
    const add = await call('POST', '/items', { name: 'Queso' })
    for (const c of [a, b]) assert.deepEqual(await c.next(), { event: 'change', data: add.body })
    a.close()
    b.close()
  })

  test('cambiar la contraseña corta las conexiones y las demás sesiones', async () => {
    const t1 = await login('ana', 'otra-clave-1')
    const t2 = await login('ana', 'otra-clave-1')
    const s = await listen(t2)
    await s.next()
    assert.equal((await call('POST', '/users/me/password', { current: 'mal', password: 'nueva-clave-1' }, t1)).status, 400)
    assert.equal((await call('POST', '/users/me/password', { current: 'otra-clave-1', password: 'nueva-clave-1' }, t1)).status, 200)
    assert.equal(await s.next(), null)
    assert.equal((await call('GET', '/state', undefined, t2)).status, 401)
    assert.equal((await call('GET', '/state', undefined, t1)).status, 200)
    assert.ok(await login('ana', 'nueva-clave-1'))
  })
})
