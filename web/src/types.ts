export type Color = '' | 'amarillo' | 'rojo'
export type Meal = 'desayuno' | 'almuerzo' | 'merienda' | 'cena'

export interface User {
  id: number
  username: string
  display_name: string
  is_admin: boolean
}
export interface AdminUser extends User {
  active: boolean
}
export interface Item {
  id: number
  key: string
  name: string
  quantity: string
  note: string
  color: Color
  bought: boolean
  sort: number
}
export interface Stock {
  id: number
  key: string
  name: string
  quantity: string
  note: string
}
export interface Menu {
  id: number
  name: string
  start_date: string
  days: number
  people: { name: string; count: number }[]
  alerts: { name: string; count: number; color: Color }[]
}
export interface Dish {
  id: number
  menu_id: number
  day: number
  meal: Meal
  name: string
  note: string
  color: Color
}
export interface Tables {
  items: Item
  inventory: Stock
  menus: Menu
  dishes: Dish
}
export type Table = keyof Tables
export type Delta = { rev: number } & { [T in Table]?: { set: Tables[T][]; del: number[] } }
export type State = { rev: number } & { [T in Table]: Tables[T][] }

export interface ImportRow {
  name: string
  quantity?: string
  note?: string
  color?: Color
  bought?: boolean
  have?: string
}

export const COLOR_LABEL: Record<Exclude<Color, ''>, string> = { amarillo: 'Intolerancia', rojo: 'Alergia' }
export const MEALS: { id: Meal; label: string }[] = [
  { id: 'desayuno', label: 'Desayuno' },
  { id: 'almuerzo', label: 'Almuerzo' },
  { id: 'merienda', label: 'Merienda' },
  { id: 'cena', label: 'Cena' },
]
