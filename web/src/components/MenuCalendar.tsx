import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { api } from '../api.ts'
import { dayDate } from '../excel.ts'
import { COLOR_LABEL, MEALS, type Color, type Dish, type Meal, type Menu, type State } from '../types.ts'
import { ColorPicker, Dialog, Field, Form, Icon, PageHead, Tag, save, toast } from './ui.tsx'

const iso = (d: Date) => d.toLocaleDateString('sv')
const DAY = 86_400_000
const today = () => iso(new Date())

export function MenuCalendar({ data }: { data: State }) {
  const menus = useMemo(() => [...data.menus].sort((a, b) => a.start_date.localeCompare(b.start_date) || a.id - b.id), [data.menus])
  const [selected, setSelected] = useState<number | null>(null)
  const [form, setForm] = useState<'new' | 'edit' | null>(null)
  const [slot, setSlot] = useState<{ day: number; meal: Meal } | null>(null)
  const [dish, setDish] = useState<Dish | null>(null)
  const phone = useMedia('(max-width: 699px)')

  // Si no se ha elegido uno: el que está en marcha o el siguiente; si ya pasaron todos, el último.
  const menu =
    menus.find((m) => m.id === selected) ?? menus.find((m) => iso(dayDate(m.start_date, m.days - 1)) >= today()) ?? menus.at(-1)
  const dishes = useMemo(() => {
    const map = new Map<string, Dish[]>()
    for (const d of [...data.dishes].sort((a, b) => a.id - b.id)) {
      if (d.menu_id !== menu?.id) continue
      const k = `${d.day}|${d.meal}`
      map.set(k, [...(map.get(k) ?? []), d])
    }
    return map
  }, [data.dishes, menu?.id])

  return (
    <>
      <PageHead
        title={menu?.name ?? 'Menú'}
        sub={menu && dayDate(menu.start_date, 0).toLocaleDateString('es-ES', { day: 'numeric', month: 'long' }) + ' al ' + dayDate(menu.start_date, menu.days - 1).toLocaleDateString('es-ES', { day: 'numeric', month: 'long' })}
        more={[...(menu ? [{ label: 'Editar menú', run: () => setForm('edit') }] : []), { label: 'Nuevo menú', run: () => setForm('new') }]}
        morePhoneOnly
      >
        {menu && (
          <button className="btn wide-only" onClick={() => setForm('edit')}>
            Editar menú
          </button>
        )}
        <button className={`btn wide-only ${menu ? '' : 'primary'}`} onClick={() => setForm('new')}>
          <Icon name="plus" /> Nuevo menú
        </button>
      </PageHead>
      {menus.length > 1 && (
        <select className="menu-select" aria-label="Menú" value={menu?.id} onChange={(e) => setSelected(Number(e.target.value))}>
          {menus.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
      )}

      {!menu ? (
        <div className="empty">
          <p>Crea un menú con sus fechas y rellena el desayuno, el almuerzo, la merienda y la cena de cada día.</p>
          <button className="btn primary phone-only" onClick={() => setForm('new')}>
            Nuevo menú
          </button>
        </div>
      ) : (
        <>
          {phone ? (
            <DayPager key={menu.id} menu={menu} dishes={dishes} onAdd={(day, meal) => setSlot({ day, meal })} onDish={setDish} />
          ) : (
            <>
          <p className="legend">
            <Tag color="amarillo" /> <Tag color="rojo" /> <span className="muted">Sin color, no hay problema.</span>
          </p>
          <div className="calendar" style={{ '--days': menu.days } as React.CSSProperties}>
            <div className="cal-corner" />
            {MEALS.map((m, i) => (
              <div key={m.id} className="cal-meal" style={{ gridRow: i + 2 }}>
                {m.label}
              </div>
            ))}
            {Array.from({ length: menu.days }, (_, day) => {
              const date = dayDate(menu.start_date, day)
              return (
                <Fragment key={day}>
                  <h2 className={`cal-day ${iso(date) === today() ? 'today' : ''}`} style={{ gridColumn: day + 2 }}>
                    <span>{date.toLocaleDateString('es-ES', { weekday: 'long' })}</span> {date.getDate()}
                  </h2>
                  {MEALS.map((m, i) => (
                    <div key={m.id} className="cal-cell" style={{ gridColumn: day + 2, gridRow: i + 2 }}>
                      {(dishes.get(`${day}|${m.id}`) ?? []).map((d) => (
                        <DishButton key={d.id} dish={d} onClick={() => setDish(d)} />
                      ))}
                      <button className="add-dish" aria-label={`Añadir a ${m.label}, ${date.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric' })}`} onClick={() => setSlot({ day, meal: m.id })}>
                        <Icon name="plus" />
                      </button>
                    </div>
                  ))}
                </Fragment>
              )
            })}
          </div>
            </>
          )}

          <div className="menu-info">
            <section>
              <h2>Personas</h2>
              <table>
                <tbody>
                  {menu.people.map((p, i) => (
                    <tr key={i}>
                      <th scope="row">{p.name}</th>
                      <td>{p.count}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <th scope="row">Total</th>
                    <td>{menu.people.reduce((n, p) => n + p.count, 0)}</td>
                  </tr>
                </tfoot>
              </table>
            </section>
            <section>
              <h2>Intolerancias y alergias</h2>
              {menu.alerts.length ? (
                <ul className="alerts">
                  {menu.alerts.map((a, i) => (
                    <li key={i} className={`c-${a.color || 'none'}`}>
                      <span>{a.name}</span>
                      <span>{a.count === 1 ? '1 persona' : a.count ? `${a.count} personas` : ''}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted">Ninguna apuntada.</p>
              )}
            </section>
          </div>
        </>
      )}

      {form && (
        <MenuDialog
          menu={form === 'edit' ? menu! : null}
          count={form === 'edit' ? data.dishes.filter((d) => d.menu_id === menu!.id).length : 0}
          onClose={() => setForm(null)}
          onCreated={setSelected}
        />
      )}
      {menu && slot && <AddDishes menu={menu} {...slot} onClose={() => setSlot(null)} />}
      {menu && dish && <DishDialog key={dish.id} menu={menu} dish={dish} onClose={() => setDish(null)} />}
    </>
  )
}

const DishButton = ({ dish: d, onClick }: { dish: Dish; onClick: () => void }) => (
  <button className={`dish c-${d.color || 'none'}`} onClick={onClick}>
    {d.name}
    <Tag color={d.color} />
    {d.note && <small>{d.note}</small>}
  </button>
)

function useMedia(query: string) {
  const [match, setMatch] = useState(() => matchMedia(query).matches)
  useEffect(() => {
    const m = matchMedia(query)
    const on = () => setMatch(m.matches)
    m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [query])
  return match
}

/** En el móvil, un día por pantalla: se pasa deslizando o tocando el día. Empieza por hoy si está en el menú. */
function DayPager({ menu, dishes, onAdd, onDish }: { menu: Menu; dishes: Map<string, Dish[]>; onAdd: (day: number, meal: Meal) => void; onDish: (d: Dish) => void }) {
  const days = Array.from({ length: menu.days }, (_, i) => ({ i, date: dayDate(menu.start_date, i) }))
  const first = Math.max(0, days.findIndex((d) => iso(d.date) === today()))
  const [day, setDay] = useState(first)
  const pages = useRef<HTMLDivElement>(null)
  const tabs = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const el = pages.current!
    el.scrollLeft = first * el.clientWidth
  }, [first])
  useEffect(() => {
    // Solo mueve la tira de días, nunca la página.
    const strip = tabs.current!
    const tab = strip.children[day] as HTMLElement | undefined
    if (tab) strip.scrollTo({ left: tab.offsetLeft - (strip.clientWidth - tab.clientWidth) / 2, behavior: 'smooth' })
  }, [day])

  const colorOf = (d: number) => {
    const all = MEALS.flatMap((m) => dishes.get(`${d}|${m.id}`) ?? [])
    return all.some((x) => x.color === 'rojo') ? 'rojo' : all.some((x) => x.color) ? 'amarillo' : ''
  }

  return (
    <>
      <div className="days" ref={tabs} role="group" aria-label="Día">
        {days.map(({ i, date }) => {
          const c = colorOf(i)
          return (
            <button key={i} aria-pressed={i === day} onClick={() => pages.current!.scrollTo({ left: i * pages.current!.clientWidth, behavior: 'smooth' })}>
              <span aria-hidden="true">{iso(date) === today() ? 'Hoy' : date.toLocaleDateString('es-ES', { weekday: 'short' })}</span>
              <b aria-hidden="true">{date.getDate()}</b>
              <span className="sr">
                {date.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric' })}
                {c && `, con ${COLOR_LABEL[c].toLowerCase()}`}
              </span>
              <i className={c ? `c-${c}` : ''} />
            </button>
          )
        })}
      </div>
      <div
        className="pages"
        ref={pages}
        onScroll={(e) => {
          const el = e.currentTarget
          setDay(Math.min(menu.days - 1, Math.max(0, Math.round(el.scrollLeft / el.clientWidth))))
        }}
      >
        {days.map(({ i, date }) => (
          <section key={i} className="page" aria-label={date.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric' })} inert={i !== day}>
            {MEALS.map((m) => {
              const list = dishes.get(`${i}|${m.id}`) ?? []
              return (
                <div key={m.id} className="meal">
                  <div className="meal-head">
                    <h2>{m.label}</h2>
                    <button className="icon-btn" aria-label={`Añadir a ${m.label}, ${date.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric' })}`} onClick={() => onAdd(i, m.id)}>
                      <Icon name="plus" />
                    </button>
                  </div>
                  {list.map((d) => (
                    <DishButton key={d.id} dish={d} onClick={() => onDish(d)} />
                  ))}
                </div>
              )
            })}
          </section>
        ))}
      </div>
    </>
  )
}

function AddDishes({ menu, day, meal, onClose }: { menu: Menu; day: number; meal: Meal; onClose: () => void }) {
  const [text, setText] = useState('')
  const [color, setColor] = useState<Color>('')
  const [note, setNote] = useState('')
  const title = `${MEALS.find((m) => m.id === meal)!.label} del ${dayDate(menu.start_date, day).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric' })}`
  return (
    <Dialog title={title} onClose={onClose}>
      <Form
        onSubmit={async () => {
          const names = text.split('\n').map((s) => s.trim()).filter(Boolean)
          if (await save(api.addDishes(menu.id, names.map((name) => ({ day, meal, name, note: note.trim(), color }))))) onClose()
        }}
      >
        {(busy) => (
          <>
            <Field label="Comidas" hint="Una por línea. Si solo una lleva aviso, añádela aparte.">
              <textarea rows={4} value={text} onChange={(e) => setText(e.target.value)} placeholder={'Ensalada\nEspaguetis con albóndigas\nFruta'} required data-focus />
            </Field>
            <ColorPicker value={color} onChange={setColor} />
            {color && (
              <Field label="Qué hay que tener en cuenta">
                <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="Lleva lactosa: 2 raciones aparte" />
              </Field>
            )}
            <div className="buttons">
              <button className="btn primary" disabled={busy}>
                Añadir
              </button>
            </div>
          </>
        )}
      </Form>
    </Dialog>
  )
}

function DishDialog({ menu, dish, onClose }: { menu: Menu; dish: Dish; onClose: () => void }) {
  const [f, setF] = useState({ day: dish.day, meal: dish.meal, name: dish.name, note: dish.note, color: dish.color })
  const remove = async () => {
    if (!(await save(api.deleteDish(dish.id)))) return
    onClose()
    const { day, meal, name, note, color } = dish
    toast(`«${name}» borrado`, { label: 'Deshacer', run: () => void save(api.addDishes(menu.id, [{ day, meal, name, note, color }])) })
  }
  return (
    <Dialog title="Editar comida" onClose={onClose}>
      <Form onSubmit={async () => (await save(api.updateDish(dish.id, { ...f, name: f.name.trim(), note: f.note.trim() }))) && onClose()}>
        {(busy) => (
          <>
            <Field label="Comida">
              <input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={200} required />
            </Field>
            <ColorPicker value={f.color} onChange={(color) => setF({ ...f, color })} />
            <Field label="Nota">
              <input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} maxLength={500} placeholder="Lleva lactosa: 2 raciones aparte" />
            </Field>
            <div className="two">
              <Field label="Día">
                <select value={f.day} onChange={(e) => setF({ ...f, day: Number(e.target.value) })}>
                  {Array.from({ length: menu.days }, (_, d) => (
                    <option key={d} value={d}>
                      {dayDate(menu.start_date, d).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric' })}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Momento">
                <select value={f.meal} onChange={(e) => setF({ ...f, meal: e.target.value as Meal })}>
                  {MEALS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <div className="buttons">
              <button type="button" className="btn danger-text" onClick={() => void remove()}>
                Borrar
              </button>
              <button className="btn primary" disabled={busy}>
                Guardar
              </button>
            </div>
          </>
        )}
      </Form>
    </Dialog>
  )
}

const DEFAULT_PEOPLE = ['Lobatos', 'Rangers', 'Pioneros', 'Rutas', 'Responsables'].map((name) => ({ name, count: 0 }))
const DEFAULT_ALERTS: Menu['alerts'] = [
  { name: 'Lactosa', count: 0, color: 'amarillo' },
  { name: 'Gluten', count: 0, color: 'amarillo' },
  { name: 'Frutos secos', count: 0, color: 'rojo' },
  { name: 'LPT', count: 0, color: 'rojo' },
]
const num = (s: string) => Math.max(0, Math.min(9999, Math.trunc(Number(s)) || 0))

function MenuDialog({ menu, count, onClose, onCreated }: { menu: Menu | null; count: number; onClose: () => void; onCreated: (id: number) => void }) {
  const [name, setName] = useState(menu?.name ?? '')
  const [start, setStart] = useState(menu?.start_date ?? today())
  const [end, setEnd] = useState(menu ? iso(dayDate(menu.start_date, menu.days - 1)) : iso(dayDate(today(), 3)))
  const [people, setPeople] = useState(menu?.people ?? DEFAULT_PEOPLE)
  const [alerts, setAlerts] = useState(menu?.alerts ?? DEFAULT_ALERTS)
  const [confirming, setConfirming] = useState(false)

  const submit = async () => {
    const days = Math.round((Date.parse(end) - Date.parse(start)) / DAY) + 1
    if (!(days >= 1 && days <= 31)) return toast(days < 1 ? 'El último día tiene que ser después del primero.' : 'Un menú puede tener 31 días como mucho.')
    const body = { name: name.trim(), start_date: start, days, people: people.filter((p) => p.name.trim()), alerts: alerts.filter((a) => a.name.trim()) }
    if (menu) {
      if (await save(api.updateMenu(menu.id, body))) onClose()
      return
    }
    const req = api.addMenu(body)
    if (await save(req)) {
      onCreated((await req).menus!.set[0]!.id)
      onClose()
    }
  }

  return (
    <Dialog title={menu ? 'Editar menú' : 'Nuevo menú'} onClose={onClose}>
      <Form onSubmit={submit}>
        {(busy) => (
          <>
            <Field label="Nombre">
              <input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="Campamento de Navidad" required data-focus={!menu || undefined} />
            </Field>
            <div className="two">
              <Field label="Primer día">
                <input
                  type="date"
                  value={start}
                  required
                  onChange={(e) => {
                    // Al mover el primer día se mueve el menú entero.
                    const v = e.target.value
                    if (v && start && end) setEnd(iso(dayDate(v, Math.round((Date.parse(end) - Date.parse(start)) / DAY))))
                    setStart(v)
                  }}
                />
              </Field>
              <Field label="Último día">
                <input type="date" value={end} min={start} required onChange={(e) => setEnd(e.target.value)} />
              </Field>
            </div>

            <fieldset className="rows">
              <legend>Personas</legend>
              {people.map((p, i) => (
                <div key={i}>
                  <input aria-label="Grupo" value={p.name} maxLength={60} onChange={(e) => setPeople(people.with(i, { ...p, name: e.target.value }))} />
                  <input aria-label={`Cuántas personas: ${p.name}`} type="number" inputMode="numeric" min={0} max={9999} value={p.count || ''} placeholder="0" onChange={(e) => setPeople(people.with(i, { ...p, count: num(e.target.value) }))} />
                  <button type="button" className="icon-btn" aria-label={`Quitar ${p.name}`} onClick={() => setPeople(people.toSpliced(i, 1))}>
                    <Icon name="close" />
                  </button>
                </div>
              ))}
              <button type="button" className="link" onClick={() => setPeople([...people, { name: '', count: 0 }])}>
                Añadir grupo
              </button>
            </fieldset>

            <fieldset className="rows">
              <legend>Intolerancias y alergias</legend>
              {alerts.map((a, i) => (
                <div key={i} className={`c-${a.color || 'none'}`}>
                  <input aria-label="Intolerancia o alergia" value={a.name} maxLength={60} onChange={(e) => setAlerts(alerts.with(i, { ...a, name: e.target.value }))} />
                  <select aria-label={`Tipo: ${a.name}`} value={a.color} onChange={(e) => setAlerts(alerts.with(i, { ...a, color: e.target.value as Color }))}>
                    <option value="amarillo">Intolerancia</option>
                    <option value="rojo">Alergia</option>
                  </select>
                  <input aria-label={`Cuántas personas: ${a.name}`} type="number" inputMode="numeric" min={0} max={9999} value={a.count || ''} placeholder="0" onChange={(e) => setAlerts(alerts.with(i, { ...a, count: num(e.target.value) }))} />
                  <button type="button" className="icon-btn" aria-label={`Quitar ${a.name}`} onClick={() => setAlerts(alerts.toSpliced(i, 1))}>
                    <Icon name="close" />
                  </button>
                </div>
              ))}
              <button type="button" className="link" onClick={() => setAlerts([...alerts, { name: '', count: 0, color: 'amarillo' }])}>
                Añadir otra
              </button>
            </fieldset>

            {confirming ? (
              <div className="confirm">
                <p>Se borra el menú con sus {count} comidas para todo el mundo. No se puede deshacer.</p>
                <div className="buttons">
                  <button type="button" className="btn" onClick={() => setConfirming(false)}>
                    Cancelar
                  </button>
                  <button type="button" className="btn danger" onClick={async () => (await save(api.deleteMenu(menu!.id))) && onClose()}>
                    Borrar menú
                  </button>
                </div>
              </div>
            ) : (
              <div className="buttons">
                {menu && (
                  <button type="button" className="btn danger-text" onClick={() => setConfirming(true)}>
                    Borrar menú
                  </button>
                )}
                <button className="btn primary" disabled={busy}>
                  {menu ? 'Guardar' : 'Crear menú'}
                </button>
              </div>
            )}
          </>
        )}
      </Form>
    </Dialog>
  )
}
