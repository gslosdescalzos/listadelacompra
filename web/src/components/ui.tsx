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
}
export const Icon = ({ name }: { name: keyof typeof PATHS }) => (
  <svg className="icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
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
  return (
    <div className="toasts" role="status">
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
    ref.current?.showModal()
  }, [])
  return (
    <dialog ref={ref} aria-label={title} onClose={onClose} onMouseDown={(e) => e.target === ref.current && ref.current?.close()}>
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
