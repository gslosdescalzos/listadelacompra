import { useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../api.ts'
import { downloadExcel, readList } from '../excel.ts'
import { type Remaining, nameKey, remaining } from '../quantity.ts'
import { setBought } from '../store.ts'
import type { Color, ImportRow, Item, State } from '../types.ts'
import { ColorPicker, Dialog, Field, Form, Icon, PageHead, Tag, save, toast } from './ui.tsx'

export function Shopping({ data }: { data: State }) {
  const [onlyWarned, setOnlyWarned] = useState(false)
  const [query, setQuery] = useState('')
  const [showDone, setShowDone] = useState(false)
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

  // Lo marcado baja a «Comprado» cuando se para de marcar un momento: si se moviera al instante,
  // el siguiente toque caería en otro producto.
  const boughtIds = data.items.filter((i) => i.bought).map((i) => i.id).join()
  const [settled, setSettled] = useState(boughtIds)
  useEffect(() => {
    const t = setTimeout(() => setSettled(boughtIds), 1200)
    return () => clearTimeout(t)
  }, [boughtIds])
  const down = useMemo(() => new Set(settled.split(',').map(Number)), [settled])

  const bought = rows.filter((r) => r.item.bought).length
  const pending = rows.filter((r) => !r.item.bought && r.left.status !== 'cubierto').length
  const warned = rows.filter((r) => r.item.color).length
  const q = nameKey(query)
  const shown = rows.filter((r) => (!onlyWarned || !warned || r.item.color) && (!q || r.item.key.includes(q) || nameKey(r.item.note).includes(q)))
  const todo = shown.filter((r) => !down.has(r.item.id) && r.left.status !== 'cubierto')
  const covered = shown.filter((r) => !down.has(r.item.id) && r.left.status === 'cubierto')
  const done = shown.filter((r) => down.has(r.item.id))

  const pick = async (f: File | undefined) => {
    if (!f) return
    try {
      setImporting(await readList(await f.arrayBuffer()))
    } catch (e) {
      toast((e as Error).message)
    }
  }
  const exportExcel = async () => {
    try {
      const share = await downloadExcel(data)
      await share?.().catch((e: Error) => {
        // iOS solo abre la hoja de compartir justo después de un toque: si ha tardado, se pide otro.
        if (e.name === 'NotAllowedError') toast('El Excel está listo.', { label: 'Guardar o enviar', run: () => void share().catch(() => {}) })
      })
    } catch {
      toast('No se ha podido crear el Excel. Vuelve a probar.')
    }
  }
  const pickFile = () => file.current?.click()
  const list = (rs: typeof rows) => (
    <ul className="list">
      {rs.map((r) => (
        <Row key={r.item.id} {...r} onEdit={setEditing} />
      ))}
    </ul>
  )

  return (
    <>
      <PageHead
        title="Lista de la compra"
        sub={rows.length ? (pending ? `Faltan ${pending} de ${rows.length}` : 'Está todo') : 'Todavía no hay nada'}
        add={{ label: 'Añadir', run: () => setAdding(true) }}
        more={[
          { label: 'Importar Excel', run: pickFile },
          { label: 'Exportar Excel', run: () => void exportExcel() },
          ...(bought ? [{ label: 'Desmarcar lo comprado', run: () => void save(api.bulk('uncheck')) }] : []),
          ...(rows.length ? [{ label: 'Vaciar la lista', run: () => setClearing(true), danger: true }] : []),
        ]}
      >
        <button className="btn wide-only" onClick={pickFile}>
          Importar Excel
        </button>
        <button className="btn wide-only" onClick={() => void exportExcel()}>
          Exportar Excel
        </button>
      </PageHead>
      <input
        ref={file}
        type="file"
        hidden
        accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        onChange={(e) => {
          void pick(e.target.files?.[0])
          e.target.value = ''
        }}
      />

      {rows.length === 0 ? (
        <div className="empty">
          <p>Añade el primer producto o importa el Excel con la pestaña «Lista de la compra».</p>
          <button className="btn" onClick={pickFile}>
            Importar Excel
          </button>
        </div>
      ) : (
        <>
          <progress max={rows.length} value={rows.length - pending} aria-label="Productos que ya están" />
          <div className="filters">
            <input type="search" enterKeyHint="search" autoCorrect="off" placeholder="Buscar" aria-label="Buscar en la lista" value={query} onChange={(e) => setQuery(e.target.value)} />
            {warned > 0 && (
              <button className="chip" aria-pressed={onlyWarned} onClick={() => setOnlyWarned(!onlyWarned)}>
                Con aviso <b>{warned}</b>
              </button>
            )}
          </div>

          {todo.length > 0 ? list(todo) : !shown.length ? <p className="empty">Nada coincide con «{query}».</p> : !q && !onlyWarned && <p className="empty">No queda nada por comprar.</p>}
          {covered.length > 0 && (
            <>
              <h2 className="group">Ya hay suficiente</h2>
              {list(covered)}
            </>
          )}
          {done.length > 0 && (
            <>
              <button className="group" aria-expanded={showDone || !!q} onClick={() => setShowDone(!showDone)}>
                Comprado <b>{done.length}</b> <Icon name="down" />
              </button>
              {(showDone || !!q) && list(done)}
            </>
          )}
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

/** Toda la fila marca o desmarca; el lápiz edita. */
function Row({ item, have, left, onEdit }: { item: Item; have?: string; left: Remaining; onEdit: (i: Item) => void }) {
  return (
    <li className={`row c-${item.color || 'none'} ${item.bought ? 'done' : ''}`}>
      <label>
        <input type="checkbox" checked={item.bought} aria-label={`Comprado: ${item.name}`} onChange={(e) => setBought(item.id, e.target.checked)} />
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
              {left.status === 'revisar' ? `Hay ${have}: resta a mano` : `De ${item.quantity}, hay ${have}`}
            </span>
          )}
        </span>
      </label>
      <button className="icon-btn" aria-label={`Editar ${item.name}`} onClick={() => onEdit(item)}>
        <Icon name="edit" />
      </button>
    </li>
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
              <input ref={nameInput} value={name} onChange={(e) => setName(e.target.value)} maxLength={120} required data-focus={!item || undefined} />
            </Field>
            <div className="two">
              <Field label="Hace falta">
                <input value={quantity} onChange={(e) => setQuantity(e.target.value)} maxLength={60} placeholder="33 L" autoCapitalize="none" autoCorrect="off" />
              </Field>
              <Field label="Ya hay">
                <input value={stock} onChange={(e) => setStock(e.target.value)} maxLength={60} placeholder="5 L" autoCapitalize="none" autoCorrect="off" />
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
