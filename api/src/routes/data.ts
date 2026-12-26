import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { type Ctx, HttpError, requireUser } from '../app.ts'
import type { DB } from '../db.ts'
import type { Delta } from '../live.ts'

export const nameKey = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()

const clean = (max: number) => z.string().trim().max(max, `Texto demasiado largo (máximo ${max} caracteres)`)
const name = clean(120).refine((s) => nameKey(s) !== '', 'Escribe un nombre')
const quantity = clean(60)
const note = clean(500)
const color = z.enum(['', 'amarillo', 'rojo'])
const id = z.coerce.number().int().positive()
const date = z.iso.date('La fecha no es válida')

const itemFields = z.object({
  name,
  quantity: quantity.optional(),
  note: note.optional(),
  color: color.optional(),
  bought: z.boolean().optional(),
  sort: z.number().int().optional(),
  /** Lo que ya hay: se guarda en el inventario con el mismo nombre. Vacío = no hay. */
  have: quantity.optional(),
})
const itemPatch = itemFields.partial()
const importBody = z.object({
  mode: z.enum(['merge', 'replace']),
  rows: z.array(itemFields.omit({ sort: true })).min(1, 'El fichero no tiene productos').max(1000, 'Demasiadas filas (máximo 1000)'),
})
const bulkBody = z.object({ action: z.enum(['uncheck', 'clear-bought', 'clear']) })
const inventoryFields = z.object({ name, quantity: quantity.optional(), note: note.optional() })
const inventoryPatch = inventoryFields.partial()

const menuFields = z.object({
  name,
  start_date: date,
  days: z.number().int().min(1, 'El menú necesita al menos un día').max(31, 'Un menú puede tener 31 días como mucho'),
  people: z.array(z.object({ name: clean(60), count: z.number().int().min(0).max(9999) })).max(30),
  alerts: z.array(z.object({ name: clean(60), count: z.number().int().min(0).max(9999), color })).max(30),
})
const menuPatch = menuFields.partial()
const meal = z.enum(['desayuno', 'almuerzo', 'merienda', 'cena'])
const dishFields = z.object({ day: z.number().int().min(0).max(30), meal, name: clean(200).min(1, 'Escribe la comida'), note: note.optional(), color: color.optional() })
const dishPatch = dishFields.partial()

type Row = Record<string, string | number | null>
type ItemRow = { id: number; key: string; name: string; bought: number }

const itemOut = (r: Row) => ({ ...r, id: r.id as number, bought: r.bought === 1 })
const plain = (r: Row) => ({ ...r, id: r.id as number })
const menuOut = (r: Row) => ({ ...r, id: r.id as number, people: JSON.parse(r.people as string), alerts: JSON.parse(r.alerts as string) })

const all = (db: DB, sql: string) => db.prepare(sql).all() as Row[]
const byId = (db: DB, table: string, rowId: number) => db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(rowId) as Row | undefined

/** Actualiza solo las columnas que vienen. Los nombres de columna salen de los esquemas, nunca del cliente. */
function update(db: DB, table: string, rowId: number, values: Record<string, string | number | undefined>) {
  const cols = Object.entries(values).filter((e): e is [string, string | number] => e[1] !== undefined)
  if (cols.length) db.prepare(`UPDATE ${table} SET ${cols.map(([c]) => `${c} = ?`).join(', ')} WHERE id = ?`).run(...cols.map(([, v]) => v), rowId)
}

const bit = (b: boolean | undefined) => (b === undefined ? undefined : b ? 1 : 0)

export function dataRoutes(app: FastifyInstance, { db, live }: Ctx) {
  const mustExist = (table: string, rowId: number, message: string) => {
    const row = byId(db, table, rowId)
    if (!row) throw new HttpError(404, message)
    return row
  }
  const keyTaken = (table: 'items' | 'inventory', key: string, except = 0) =>
    !!db.prepare(`SELECT 1 FROM ${table} WHERE key = ? AND id != ?`).get(key, except)

  /** Pone, cambia o quita lo que hay de un producto. */
  const setHave = (d: Delta, itemName: string, have: string) => {
    const key = nameKey(itemName)
    const row = db.prepare('SELECT id FROM inventory WHERE key = ?').get(key) as { id: number } | undefined
    if (!have) {
      if (!row) return
      db.prepare('DELETE FROM inventory WHERE id = ?').run(row.id)
      d.del('inventory', row.id)
    } else {
      const saved = db
        .prepare('INSERT INTO inventory (key, name, quantity) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET quantity = excluded.quantity RETURNING *')
        .get(key, itemName, have) as Row
      d.set('inventory', plain(saved))
    }
  }

  const insertItem = (d: Delta, b: z.infer<typeof itemFields>) => {
    const row = db
      .prepare(
        `INSERT INTO items (key, name, quantity, note, color, bought, sort)
         VALUES (?, ?, ?, ?, ?, ?, COALESCE(?, (SELECT COALESCE(MAX(sort), 0) + 1 FROM items))) RETURNING *`,
      )
      .get(nameKey(b.name), b.name, b.quantity ?? '', b.note ?? '', b.color ?? '', b.bought ? 1 : 0, b.sort ?? null) as Row
    d.set('items', itemOut(row))
    if (b.have !== undefined) setHave(d, b.name, b.have)
  }

  app.addHook('onRequest', async (req) => {
    requireUser(req)
  })

  app.get('/api/state', async () => ({
    rev: live.rev(),
    items: all(db, 'SELECT * FROM items').map(itemOut),
    inventory: all(db, 'SELECT * FROM inventory').map(plain),
    menus: all(db, 'SELECT * FROM menus').map(menuOut),
    dishes: all(db, 'SELECT * FROM dishes').map(plain),
  }))

  app.get('/api/events', { logLevel: 'warn' }, (req, reply) => {
    const user = requireUser(req)
    reply.hijack()
    reply.raw.writeHead(200, {
      ...(reply.getHeaders() as Record<string, string>), // CORS
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store, no-transform',
      'X-Accel-Buffering': 'no',
    })
    live.add(reply.raw, user.id)
  })

  // --- Lista de la compra

  app.post('/api/items', async (req, reply) => {
    const b = itemFields.parse(req.body)
    if (keyTaken('items', nameKey(b.name))) throw new HttpError(409, `«${b.name}» ya está en la lista`)
    return reply.status(201).send(live.commit((d) => insertItem(d, b)))
  })

  app.patch<{ Params: { id: string } }>('/api/items/:id', async (req) => {
    const itemId = id.parse(req.params.id)
    const b = itemPatch.parse(req.body)
    const old = mustExist('items', itemId, 'Ese producto ya no está en la lista') as unknown as ItemRow
    const key = b.name === undefined ? old.key : nameKey(b.name)
    if (key !== old.key && keyTaken('items', key, itemId)) throw new HttpError(409, `«${b.name}» ya está en la lista`)
    return live.commit((d) => {
      update(db, 'items', itemId, {
        key,
        name: b.name,
        quantity: b.quantity,
        note: b.note,
        color: b.color,
        bought: bit(b.bought),
        sort: b.sort,
      })
      // Al cambiar el nombre, lo que ya había sigue unido al producto.
      if (b.name !== undefined && b.name !== old.name && !keyTaken('inventory', key, inventoryId(old.key))) {
        const inv = db.prepare('UPDATE inventory SET key = ?, name = ? WHERE key = ? RETURNING *').get(key, b.name, old.key) as Row | undefined
        if (inv) d.set('inventory', plain(inv))
      }
      if (b.have !== undefined) setHave(d, b.name ?? old.name, b.have)
      d.set('items', itemOut(byId(db, 'items', itemId)!))
    })
  })
  const inventoryId = (key: string) => (db.prepare('SELECT id FROM inventory WHERE key = ?').get(key) as { id: number } | undefined)?.id ?? 0

  app.delete<{ Params: { id: string } }>('/api/items/:id', async (req) => {
    const itemId = id.parse(req.params.id)
    return live.commit((d) => {
      if (db.prepare('DELETE FROM items WHERE id = ?').run(itemId).changes) d.del('items', itemId)
    })
  })

  app.post('/api/items/bulk', async (req) => {
    const { action } = bulkBody.parse(req.body)
    return live.commit((d) => {
      if (action === 'uncheck') {
        for (const r of db.prepare('UPDATE items SET bought = 0 WHERE bought = 1 RETURNING *').all() as Row[]) d.set('items', itemOut(r))
      } else {
        const where = action === 'clear' ? '' : 'WHERE bought = 1'
        for (const r of db.prepare(`DELETE FROM items ${where} RETURNING id`).all() as { id: number }[]) d.del('items', r.id)
      }
    })
  })

  // El Excel lo lee el navegador; aquí llegan solo las filas, para no cargar la Raspberry.
  app.post('/api/items/import', async (req) => {
    const { mode, rows } = importBody.parse(req.body)
    // Nombres repetidos dentro del fichero: «Leche», «Leche (2)»…
    const used = new Set<string>()
    for (const r of rows) {
      const base = r.name
      for (let n = 2; used.has(nameKey(r.name)); n++) r.name = `${base} (${n})`
      used.add(nameKey(r.name))
    }
    return live.commit((d) => {
      const before = new Map((all(db, 'SELECT * FROM items') as unknown as (ItemRow & { color: '' | 'amarillo' | 'rojo' })[]).map((r) => [r.key, r]))
      if (mode === 'replace') {
        db.exec('DELETE FROM items')
        for (const r of before.values()) d.del('items', r.id)
      }
      for (const r of rows) {
        const old = before.get(nameKey(r.name))
        if (!old || mode === 'replace') {
          // Si el fichero no dice nada de alergias, no se pierde el aviso que ya tenía el producto.
          insertItem(d, { ...r, color: r.color ?? old?.color })
        } else {
          update(db, 'items', old.id, { name: r.name, quantity: r.quantity, note: r.note, color: r.color, bought: bit(r.bought) })
          if (r.have !== undefined) setHave(d, r.name, r.have)
          d.set('items', itemOut(byId(db, 'items', old.id)!))
        }
      }
    })
  })

  // --- Inventario: lo que ya hay, esté o no en la lista

  app.post('/api/inventory', async (req, reply) => {
    const b = inventoryFields.parse(req.body)
    const key = nameKey(b.name)
    if (keyTaken('inventory', key)) throw new HttpError(409, `«${b.name}» ya está en el inventario`)
    return reply.status(201).send(
      live.commit((d) =>
        d.set(
          'inventory',
          plain(
            db
              .prepare('INSERT INTO inventory (key, name, quantity, note) VALUES (?, ?, ?, ?) RETURNING *')
              .get(key, b.name, b.quantity ?? '', b.note ?? '') as Row,
          ),
        ),
      ),
    )
  })

  app.patch<{ Params: { id: string } }>('/api/inventory/:id', async (req) => {
    const invId = id.parse(req.params.id)
    const b = inventoryPatch.parse(req.body)
    mustExist('inventory', invId, 'Eso ya no está en el inventario')
    const key = b.name === undefined ? undefined : nameKey(b.name)
    if (key && keyTaken('inventory', key, invId)) throw new HttpError(409, `«${b.name}» ya está en el inventario`)
    return live.commit((d) => {
      update(db, 'inventory', invId, { key, ...b })
      d.set('inventory', plain(byId(db, 'inventory', invId)!))
    })
  })

  app.delete<{ Params: { id: string } }>('/api/inventory/:id', async (req) => {
    const invId = id.parse(req.params.id)
    return live.commit((d) => {
      if (db.prepare('DELETE FROM inventory WHERE id = ?').run(invId).changes) d.del('inventory', invId)
    })
  })

  // --- Menús

  app.post('/api/menus', async (req, reply) => {
    const b = menuFields.parse(req.body)
    return reply.status(201).send(
      live.commit((d) =>
        d.set(
          'menus',
          menuOut(
            db
              .prepare('INSERT INTO menus (name, start_date, days, people, alerts) VALUES (?, ?, ?, ?, ?) RETURNING *')
              .get(b.name, b.start_date, b.days, JSON.stringify(b.people), JSON.stringify(b.alerts)) as Row,
          ),
        ),
      ),
    )
  })

  app.patch<{ Params: { id: string } }>('/api/menus/:id', async (req) => {
    const menuId = id.parse(req.params.id)
    const { people, alerts, ...b } = menuPatch.parse(req.body)
    mustExist('menus', menuId, 'Ese menú ya no existe')
    if (b.days !== undefined && db.prepare('SELECT 1 FROM dishes WHERE menu_id = ? AND day >= ?').get(menuId, b.days))
      throw new HttpError(409, 'Hay comidas en los días que quitas. Bórralas o muévelas antes.')
    return live.commit((d) => {
      update(db, 'menus', menuId, { ...b, people: people && JSON.stringify(people), alerts: alerts && JSON.stringify(alerts) })
      d.set('menus', menuOut(byId(db, 'menus', menuId)!))
    })
  })

  app.delete<{ Params: { id: string } }>('/api/menus/:id', async (req) => {
    const menuId = id.parse(req.params.id)
    return live.commit((d) => {
      for (const r of db.prepare('DELETE FROM dishes WHERE menu_id = ? RETURNING id').all(menuId) as { id: number }[]) d.del('dishes', r.id)
      if (db.prepare('DELETE FROM menus WHERE id = ?').run(menuId).changes) d.del('menus', menuId)
    })
  })

  const checkDay = (menu: Row, day: number | undefined) => {
    if (day !== undefined && day >= (menu.days as number)) throw new HttpError(400, 'Ese día no está en el menú')
  }

  // Varias comidas de una vez (una por línea en la web).
  app.post<{ Params: { id: string } }>('/api/menus/:id/dishes', async (req, reply) => {
    const menuId = id.parse(req.params.id)
    const { dishes } = z.object({ dishes: z.array(dishFields).min(1, 'Escribe la comida').max(30) }).parse(req.body)
    const menu = mustExist('menus', menuId, 'Ese menú ya no existe')
    for (const b of dishes) checkDay(menu, b.day)
    return reply.status(201).send(
      live.commit((d) => {
        const stmt = db.prepare('INSERT INTO dishes (menu_id, day, meal, name, note, color) VALUES (?, ?, ?, ?, ?, ?) RETURNING *')
        for (const b of dishes) d.set('dishes', plain(stmt.get(menuId, b.day, b.meal, b.name, b.note ?? '', b.color ?? '') as Row))
      }),
    )
  })

  app.patch<{ Params: { id: string } }>('/api/dishes/:id', async (req) => {
    const dishId = id.parse(req.params.id)
    const b = dishPatch.parse(req.body)
    const dish = mustExist('dishes', dishId, 'Esa comida ya no está en el menú')
    checkDay(byId(db, 'menus', dish.menu_id as number)!, b.day)
    return live.commit((d) => {
      update(db, 'dishes', dishId, b)
      d.set('dishes', plain(byId(db, 'dishes', dishId)!))
    })
  })

  app.delete<{ Params: { id: string } }>('/api/dishes/:id', async (req) => {
    const dishId = id.parse(req.params.id)
    return live.commit((d) => {
      if (db.prepare('DELETE FROM dishes WHERE id = ?').run(dishId).changes) d.del('dishes', dishId)
    })
  })
}
