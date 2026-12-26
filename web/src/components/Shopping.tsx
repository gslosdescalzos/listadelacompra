import { useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../api.ts'
import { downloadExcel, readList } from '../excel.ts'
import { nameKey, remaining } from '../quantity.ts'
import type { Color, ImportRow, Item, State } from '../types.ts'
import { ColorPicker, Dialog, Field, Form, Icon, Tag, save, toast } from './ui.tsx'

type Filter = 'pendientes' | 'todo' | 'avisos'

export function Shopping({ data }: { data: State }) {
  const [filter, setFilter] = useState<Filter>('todo')
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState<Item | null>(null)
  const [adding, setAdding] = useState(false)
  const [importing, setImporting] = useState<ImportRow[] | null>(null)
  const [clearing, setClearing] = useState(false)
  const file = useRef<HTMLInputElement>(null)

  const have = useMemo(() => new Map(data.inventory.map((s) => [s.key, s.quantity])), [data.inventory])
  const rows = useMemo(
    () => [...data.items].sort((a, b) => a.sort - b.sort || a.id - b.id).map((item) => ({ item, have: have.get(item.key), left: remaining(item.quantity, have.get(item.key)) })),
    [data.items, have],
  )
  const isPending = (r: (typeof rows)[number]) => !r.item.bought && r.left.status !== 'cubierto'
  const pending = rows.filter(isPending).length
  const warned = rows.filter((r) => r.item.color).length
  const q = nameKey(query)
  const shown = rows.filter(
    (r) =>
      (filter === 'todo' || (filter === 'pendientes' ? isPending(r) : r.item.color)) && (!q || r.item.key.includes(q) || nameKey(r.item.note).includes(q)),
  )

  const pick = async (f: File | undefined) => {
    if (!f) return
    try {
      setImporting(await readList(await f.arrayBuffer()))
    } catch (e) {
      toast((e as Error).message)
    }
  }
  const exportExcel = () => downloadExcel(data).catch(() => toast('No se ha podido crear el Excel. Vuelve a probar.'))

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Lista de la compra</h1>
          <p className="muted">{rows.length ? (pending ? `Faltan ${pending} de ${rows.length}` : 'Está todo comprado') : 'Todavía no hay nada'}</p>
        </div>
        <div className="actions">
          <button className="btn" onClick={() => file.current?.click()}>
            Importar Excel
          </button>
          <button className="btn" onClick={exportExcel}>
            Exportar Excel
          </button>
          <button className="btn primary" onClick={() => setAdding(true)}>
            <Icon name="plus" /> Añadir
          </button>
          <input
            ref={file}
            type="file"
            hidden
            accept=".xlsx"
            onChange={(e) => {
              void pick(e.target.files?.[0])
              e.target.value = ''
            }}
          />
        </div>
      </div>

      {rows.length === 0 ? (
        <p className="empty">Añade el primer producto o importa el Excel con la pestaña «Lista de la compra».</p>
      ) : (
        <>
          <div className="filters">
            <div className="segmented" role="group" aria-label="Qué se ve">
              {(
                [
                  ['todo', `Todo ${rows.length}`],
                  ['pendientes', `Por comprar ${pending}`],
                  ['avisos', `Con aviso ${warned}`],
                ] as const
              ).map(([id, label]) => (
                <button key={id} aria-pressed={filter === id} onClick={() => setFilter(id)}>
                  {label}
                </button>
              ))}
            </div>
            <input type="search" placeholder="Buscar" aria-label="Buscar en la lista" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>

          <ul className="list">
            {shown.map(({ item, have: h, left }) => (
              <li key={item.id} className={`row c-${item.color || 'none'} ${item.bought ? 'done' : ''}`}>
                <Bought item={item} />
                <button className="row-body" onClick={() => setEditing(item)}>
                  <span className="row-main">
                    <span className="row-name">
                      {item.name} <Tag color={item.color} />
                    </span>
                    {item.note && <span className="row-note">{item.note}</span>}
                  </span>
                  <span className="row-qty">
                    <strong>{left.status === 'cubierto' ? 'Ya hay' : left.status === 'revisar' ? item.quantity || 'Revisar' : left.text}</strong>
                    {left.status !== 'todo' && (
                      <span className={left.status === 'revisar' ? 'check' : ''}>
                        {left.status === 'revisar' ? `Hay ${h}: resta a mano` : `De ${item.quantity}, hay ${h}`}
                      </span>
                    )}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {!shown.length && <p className="empty">{q ? `Nada coincide con «${query}».` : filter === 'avisos' ? 'Ningún producto está marcado con intolerancia o alergia.' : 'No queda nada por comprar.'}</p>}

          <div className="foot">
            {rows.some((r) => r.item.bought) && (
              <button className="link" onClick={() => void save(api.bulk('uncheck'))}>
                Desmarcar lo comprado
              </button>
            )}
            <button className="link danger" onClick={() => setClearing(true)}>
              Vaciar la lista
            </button>
          </div>
        </>
      )}

      {(adding || editing) && (
        <ItemDialog
          key={editing?.id ?? 'new'}
          item={editing}
          have={editing ? (have.get(editing.key) ?? '') : ''}
          onClose={() => {
            setAdding(false)
            setEditing(null)
          }}
        />
      )}
      {importing && <ImportDialog rows={importing} data={data} onClose={() => setImporting(null)} />}
      {clearing && (
        <Dialog title="Vaciar la lista" onClose={() => setClearing(false)}>
          <p>Se borran los {rows.length} productos para todo el mundo. El inventario y los menús se quedan. No se puede deshacer; si dudas, exporta antes el Excel.</p>
          <div className="buttons">
            <button className="btn" onClick={() => void exportExcel()}>
              Exportar Excel
            </button>
            <button className="btn danger" onClick={async () => (await save(api.bulk('clear'))) && setClearing(false)}>
              Vaciar la lista
            </button>
          </div>
        </Dialog>
      )}
    </>
  )
}

/** Se marca al instante y se corrige si no se ha podido guardar. */
function Bought({ item }: { item: Item }) {
  const [checked, setChecked] = useState(item.bought)
  useEffect(() => setChecked(item.bought), [item])
  return (
    <input
      type="checkbox"
      checked={checked}
      aria-label={`Comprado: ${item.name}`}
      onChange={async (e) => {
        setChecked(e.target.checked)
        if (!(await save(api.updateItem(item.id, { bought: e.target.checked })))) setChecked(item.bought)
      }}
    />
  )
}

function ItemDialog({ item, have, onClose }: { item: Item | null; have: string; onClose: () => void }) {
  const [name, setName] = useState(item?.name ?? '')
  const [quantity, setQuantity] = useState(item?.quantity ?? '')
  const [stock, setStock] = useState(have)
  const [note, setNote] = useState(item?.note ?? '')
  const [color, setColor] = useState<Color>(item?.color ?? '')
  const nameInput = useRef<HTMLInputElement>(null)
  const left = remaining(quantity, stock)

  const submit = async () => {
    // Solo se manda lo que ha cambiado, para no pisar lo que otra persona esté editando.
    const all = { name: name.trim(), quantity: quantity.trim(), note: note.trim(), color }
    if (item) {
      const changed = Object.fromEntries(Object.entries(all).filter(([k, v]) => v !== item[k as keyof typeof all]))
      if (stock.trim() !== have) changed.have = stock.trim()
      if (!Object.keys(changed).length || (await save(api.updateItem(item.id, changed)))) onClose()
    } else if (await save(api.addItem({ ...all, have: stock.trim() || undefined }))) {
      // Se queda abierta para seguir añadiendo.
      toast(`«${all.name}» añadido`)
      setName('')
      setQuantity('')
      setStock('')
      setNote('')
      setColor('')
      nameInput.current?.focus()
    }
  }
  const remove = async () => {
    if (!item || !(await save(api.deleteItem(item.id)))) return
    onClose()
    const { name, quantity, note, color, bought, sort } = item
    toast(`«${name}» borrado`, { label: 'Deshacer', run: () => void save(api.addItem({ name, quantity, note, color, bought, sort })) })
  }

  return (
    <Dialog title={item ? 'Editar producto' : 'Añadir producto'} onClose={onClose}>
      <Form onSubmit={submit}>
        {(busy) => (
          <>
            <Field label="Producto">
              <input ref={nameInput} value={name} onChange={(e) => setName(e.target.value)} maxLength={120} required autoFocus={!item} />
            </Field>
            <div className="two">
              <Field label="Hace falta">
                <input value={quantity} onChange={(e) => setQuantity(e.target.value)} maxLength={60} placeholder="33 L" />
              </Field>
              <Field label="Ya hay">
                <input value={stock} onChange={(e) => setStock(e.target.value)} maxLength={60} placeholder="5 L" />
              </Field>
            </div>
            {stock.trim() && (
              <p className="hint" role="status">
                {left.status === 'cubierto'
                  ? 'Ya hay suficiente, no hay que comprar.'
                  : left.status === 'revisar'
                    ? 'No se puede restar solo: usa la misma unidad en los dos (por ejemplo, L y L).'
                    : `Hay que comprar ${left.text}.`}
              </p>
            )}
            <Field label="Descripción">
              <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
            </Field>
            <ColorPicker value={color} onChange={setColor} />
            <div className="buttons">
              {item && (
                <button type="button" className="btn danger-text" onClick={() => void remove()}>
                  Borrar
                </button>
              )}
              <button className="btn primary" disabled={busy}>
                {item ? 'Guardar' : 'Añadir'}
              </button>
            </div>
          </>
        )}
      </Form>
    </Dialog>
  )
}

function ImportDialog({ rows, data, onClose }: { rows: ImportRow[]; data: State; onClose: () => void }) {
  const [mode, setMode] = useState<'merge' | 'replace'>('merge')
  const current = new Set(data.items.map((i) => i.key))
  const incoming = new Set(rows.map((r) => nameKey(r.name)))
  const updated = [...incoming].filter((k) => current.has(k)).length
  const removed = data.items.filter((i) => !incoming.has(i.key)).length
  return (
    <Dialog title="Importar Excel" onClose={onClose}>
      <Form
        onSubmit={async () => {
          if (await save(api.importItems(mode, rows))) {
            toast(`Importados ${rows.length} productos`)
            onClose()
          }
        }}
      >
        {(busy) => (
          <>
            <p>
              El fichero tiene {rows.length} productos: {rows.length - updated} nuevos y {updated} que ya están en la lista.
            </p>
            <ul className="preview">
              {rows.map((r, i) => (
                <li key={i} className={`c-${r.color || 'none'}`}>
                  <span>{r.name}</span>
                  <span>{r.quantity}</span>
                </li>
              ))}
            </ul>
            {data.items.length > 0 && (
              <fieldset className="choice">
                <legend>Qué hacer con la lista actual</legend>
                <label>
                  <input type="radio" name="mode" checked={mode === 'merge'} onChange={() => setMode('merge')} />
                  <span>
                    Añadir y actualizar
                    <small>Lo que no está en el fichero se queda.</small>
                  </span>
                </label>
                <label>
                  <input type="radio" name="mode" checked={mode === 'replace'} onChange={() => setMode('replace')} />
                  <span>
                    Reemplazar la lista
                    <small>{removed ? `Se borran ${removed} productos que no están en el fichero.` : 'No se borra ningún producto.'} Se desmarca lo comprado.</small>
                  </span>
                </label>
              </fieldset>
            )}
            <div className="buttons">
              <button className={`btn ${mode === 'replace' && removed ? 'danger' : 'primary'}`} disabled={busy}>
                {busy ? 'Importando…' : mode === 'replace' ? 'Reemplazar la lista' : 'Importar'}
              </button>
            </div>
          </>
        )}
      </Form>
    </Dialog>
  )
}
