import { type FormEvent, type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { receive } from '../store.ts'
import { COLOR_LABEL, type Color, type Delta } from '../types.ts'

const PATHS = {
  cart: 'M3 4h2l2.4 11h10.2L20 7H6.2M9 20h.01M17 20h.01',
  box: 'M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8',
  calendar: 'M5 6h14v14H5zM5 10h14M9 3v4M15 3v4',
  user: 'M12 12a4 4 0 100-8 4 4 0 000 8zM5 20c.6-3.6 3.4-5 7-5s6.4 1.4 7 5',
  plus: 'M12 5v14M5 12h14',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  close: 'M6 6l12 12M18 6L6 18',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  edit: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4',
  down: 'M6 9l6 6 6-6',
}
export const Icon = ({ name }: { name: keyof typeof PATHS }) => (
  <svg className="icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={name === 'more' ? 3.5 : 2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={PATHS[name]} />
  </svg>
)

// --- Avisos breves

interface Toast {
  id: number
  text: string
  action?: { label: string; run: () => void }
}
let toasts: Toast[] = []
let nextId = 1
const subs = new Set<() => void>()
const setToasts = (t: Toast[]) => {
  toasts = t
  subs.forEach((s) => s())
}
export function toast(text: string, action?: Toast['action']) {
  const id = nextId++
  setToasts([...toasts.slice(-1), { id, text, action }])
  setTimeout(() => setToasts(toasts.filter((t) => t.id !== id)), action ? 7000 : 4500)
}
export function Toasts() {
  const list = useSyncExternalStore(
    (s) => (subs.add(s), () => subs.delete(s)),
    () => toasts,
  )
  // Como «popover» se ve por encima de las ventanas abiertas (la última que se abre queda delante).
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el?.showPopover) return
    if (el.matches(':popover-open')) el.hidePopover()
    if (list.length) el.showPopover()
  }, [list])
  return (
    <div ref={ref} popover="manual" className="toasts" role="status">
      {list.map((t) => (
        <div key={t.id} className="toast">
          {t.text}
          {t.action && (
            <button
              onClick={() => {
                t.action!.run()
                setToasts(toasts.filter((x) => x.id !== t.id))
              }}
            >
              {t.action.label}
            </button>
          )}
        </div>
      ))}
    </div>
  )
}

/** Guarda un cambio y lo aplica en pantalla. Si falla, lo dice y devuelve false. */
export async function save(change: Promise<Delta>): Promise<boolean> {
  try {
    receive(await change)
    return true
  } catch (e) {
    toast((e as Error).message)
    return false
  }
}

// --- Ventanas

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    // showModal lleva el foco al primer botón; aquí, al campo marcado, o a la ventana para no abrir el teclado.
    ;(el.querySelector<HTMLElement>('[data-focus]') ?? el).focus()
    // En iOS el teclado tapa la página sin encogerla: la ventana se sube y se ajusta a lo que queda visible.
    const vv = window.visualViewport
    const fit = () => {
      if (!vv || vv.scale > 1.01) return
      el.style.setProperty('--visible', `${Math.round(vv.height)}px`)
      el.style.setProperty('--keyboard', `${Math.max(0, Math.round(innerHeight - vv.height - vv.offsetTop))}px`)
    }
    fit()
    vv?.addEventListener('resize', fit)
    vv?.addEventListener('scroll', fit)
    return () => {
      vv?.removeEventListener('resize', fit)
      vv?.removeEventListener('scroll', fit)
    }
  }, [])
  return (
    <dialog ref={ref} tabIndex={-1} aria-label={title} onClose={onClose} onMouseDown={(e) => e.target === ref.current && ref.current?.close()}>
      <div className="sheet">
        <div className="sheet-head">
          <h2>{title}</h2>
          <button type="button" className="icon-btn" aria-label="Cerrar" onClick={() => ref.current?.close()}>
            <Icon name="close" />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}

/** Formulario que no se envía dos veces mientras guarda. */
export function Form({ onSubmit, children, className = 'form' }: { onSubmit: () => Promise<unknown>; children: (busy: boolean) => ReactNode; className?: string }) {
  const [busy, setBusy] = useState(false)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    try {
      await onSubmit()
    } finally {
      setBusy(false)
    }
  }
  return (
    <form className={className} onSubmit={submit}>
      {children(busy)}
    </form>
  )
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  )
}

export function ColorPicker({ value, onChange, legend = 'Aviso' }: { value: Color; onChange: (c: Color) => void; legend?: string }) {
  return (
    <fieldset className="colors">
      <legend>{legend}</legend>
      {(['', 'amarillo', 'rojo'] as Color[]).map((c) => (
        <label key={c} className={`c-${c || 'none'}`}>
          <input type="radio" name="color" checked={value === c} onChange={() => onChange(c)} />
          {c ? COLOR_LABEL[c] : 'Sin problema'}
        </label>
      ))}
    </fieldset>
  )
}

export const Tag = ({ color }: { color: Color }) => (color ? <span className={`tag c-${color}`}>{COLOR_LABEL[color]}</span> : null)

/** Cabecera de cada pantalla. En el móvil es la barra de arriba, con las acciones en un menú y «Añadir» flotando abajo. */
export function PageHead({ title, sub, add, more = [], morePhoneOnly, children }: {
  title: string
  sub?: ReactNode
  add?: { label: string; run: () => void }
  more?: { label: string; run: () => void; danger?: boolean }[]
  /** En pantallas grandes esas mismas acciones ya están a la vista. */
  morePhoneOnly?: boolean
  children?: ReactNode
}) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <header className="page-head">
        <div className="page-title">
          <h1>{title}</h1>
          {sub && <p>{sub}</p>}
        </div>
        <div className="actions">
          {children}
          {add && (
            <button className="btn primary wide-only" onClick={add.run}>
              <Icon name="plus" /> {add.label}
            </button>
          )}
          {more.length > 0 && (
            <button className={`icon-btn more ${morePhoneOnly ? 'phone-only' : ''}`} aria-label="Más opciones" onClick={() => setOpen(true)}>
              <Icon name="more" />
            </button>
          )}
        </div>
      </header>
      {add && (
        <button className="fab" aria-label={add.label} onClick={add.run}>
          <Icon name="plus" />
        </button>
      )}
      {open && (
        <Dialog title="Opciones" onClose={() => setOpen(false)}>
          <div className="options">
            {more.map((m) => (
              <button
                key={m.label}
                className={m.danger ? 'danger' : ''}
                onClick={() => {
                  setOpen(false)
                  m.run()
                }}
              >
                {m.label}
              </button>
            ))}
          </div>
        </Dialog>
      )}
    </>
  )
}
