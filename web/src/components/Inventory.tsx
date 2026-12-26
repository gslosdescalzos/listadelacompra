import { useMemo, useState } from 'react'
import { api } from '../api.ts'
import { nameKey, remaining } from '../quantity.ts'
import type { State, Stock } from '../types.ts'
import { Dialog, Field, Form, Icon, save, toast } from './ui.tsx'

export function Inventory({ data }: { data: State }) {
  const [editing, setEditing] = useState<Stock | null>(null)
  const [adding, setAdding] = useState(false)
  const items = useMemo(() => new Map(data.items.map((i) => [i.key, i])), [data.items])
  const stock = useMemo(() => [...data.inventory].sort((a, b) => a.name.localeCompare(b.name, 'es')), [data.inventory])

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Inventario</h1>
          <p className="muted">Lo que ya hay. Se descuenta solo de la lista de la compra.</p>
        </div>
        <div className="actions">
          <button className="btn primary" onClick={() => setAdding(true)}>
            <Icon name="plus" /> Añadir
          </button>
        </div>
      </div>
      {!stock.length && <p className="empty">Apunta aquí lo que ha sobrado, por ejemplo «Leche, 5 L», y la lista dirá cuánto falta por comprar.</p>}
      <ul className="list">
        {stock.map((s) => {
          const item = items.get(s.key)
          const left = item && remaining(item.quantity, s.quantity)
          return (
            <li key={s.id} className="row">
              <button className="row-body" onClick={() => setEditing(s)}>
                <span className="row-main">
                  <span className="row-name">{s.name}</span>
                  <span className="row-note">
                    {[
                      s.note,
                      !left
                        ? 'No está en la lista'
                        : left.status === 'cubierto'
                          ? 'Suficiente, no hay que comprar'
                          : left.status === 'revisar'
                            ? `Hacen falta ${item.quantity || '(sin cantidad)'}: resta a mano`
                            : left.text && `Por comprar: ${left.text}`,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </span>
                <span className="row-qty">
                  <strong>{s.quantity || 'Sin cantidad'}</strong>
                </span>
              </button>
            </li>
          )
        })}
      </ul>
      {(adding || editing) && (
        <StockDialog
          key={editing?.id ?? 'new'}
          stock={editing}
          data={data}
          onClose={() => {
            setAdding(false)
            setEditing(null)
          }}
        />
      )}
    </>
  )
}

function StockDialog({ stock, data, onClose }: { stock: Stock | null; data: State; onClose: () => void }) {
  const [name, setName] = useState(stock?.name ?? '')
  const [quantity, setQuantity] = useState(stock?.quantity ?? '')
  const [note, setNote] = useState(stock?.note ?? '')
  const taken = new Set(data.inventory.map((s) => s.key))
  const item = data.items.find((i) => i.key === nameKey(name))

  const remove = async () => {
    if (!stock || !(await save(api.deleteStock(stock.id)))) return
    onClose()
    toast(`«${stock.name}» quitado del inventario`, {
      label: 'Deshacer',
      run: () => void save(api.addStock({ name: stock.name, quantity: stock.quantity, note: stock.note })),
    })
  }
  return (
    <Dialog title={stock ? 'Editar inventario' : 'Añadir al inventario'} onClose={onClose}>
      <Form
        onSubmit={async () => {
          const b = { name: name.trim(), quantity: quantity.trim(), note: note.trim() }
          if (await save(stock ? api.updateStock(stock.id, b) : api.addStock(b))) onClose()
        }}
      >
        {(busy) => (
          <>
            <Field label="Producto" hint="Con el mismo nombre que en la lista se descuenta solo.">
              <input value={name} onChange={(e) => setName(e.target.value)} list="productos" maxLength={120} required autoFocus={!stock} />
            </Field>
            <datalist id="productos">
              {data.items
                .filter((i) => !taken.has(i.key))
                .map((i) => (
                  <option key={i.id} value={i.name} />
                ))}
            </datalist>
            <Field label="Cantidad que hay" hint={item?.quantity ? `En la lista hacen falta ${item.quantity}.` : undefined}>
              <input value={quantity} onChange={(e) => setQuantity(e.target.value)} maxLength={60} placeholder="5 L" required />
            </Field>
            <Field label="Nota">
              <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="Dónde está, cuándo caduca…" />
            </Field>
            <div className="buttons">
              {stock && (
                <button type="button" className="btn danger-text" onClick={() => void remove()}>
                  Quitar
                </button>
              )}
              <button className="btn primary" disabled={busy}>
                {stock ? 'Guardar' : 'Añadir'}
              </button>
            </div>
          </>
        )}
      </Form>
    </Dialog>
  )
}
