import type { AdminUser, Delta, ImportRow, Item, Meal, Color, Menu, State, Stock, User } from './types.ts'

export const API_URL = (import.meta.env.VITE_API_URL || 'http://localhost:8080/api').replace(/\/$/, '')
const TOKEN_KEY = 'listacompra.token'

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export const getToken = () => localStorage.getItem(TOKEN_KEY)
export const setToken = (t: string | null) => (t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY))

let onUnauthorized = () => {}
export const setUnauthorizedHandler = (fn: () => void) => {
  onUnauthorized = fn
}
export const unauthorized = () => onUnauthorized()

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {}
  const token = getToken()
  if (token) headers.Authorization = `Bearer ${token}`
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  let res: Response
  try {
    res = await fetch(`${API_URL}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  } catch {
    throw new ApiError(0, 'No hay conexión con el servidor. No se ha guardado; vuelve a probar.')
  }
  if (res.status === 204) return undefined as T
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    if (res.status === 401 && token) onUnauthorized()
    if (res.status === 429) throw new ApiError(429, data.error || 'Demasiadas peticiones seguidas. Espera un momento.')
    throw new ApiError(res.status, data.error || `Error ${res.status}. Vuelve a probar en un momento.`)
  }
  return data as T
}

export type ItemInput = Partial<Pick<Item, 'name' | 'quantity' | 'note' | 'color' | 'bought' | 'sort'>> & { have?: string }
export type DishInput = { day: number; meal: Meal; name: string; note: string; color: Color }

export const api = {
  login: (username: string, password: string) => request<{ token: string; user: User }>('POST', '/auth/login', { username, password }),
  logout: () => request<void>('POST', '/auth/logout'),
  me: () => request<{ user: User }>('GET', '/auth/me'),
  state: () => request<State>('GET', '/state'),

  addItem: (b: ItemInput) => request<Delta>('POST', '/items', b),
  updateItem: (id: number, b: ItemInput) => request<Delta>('PATCH', `/items/${id}`, b),
  deleteItem: (id: number) => request<Delta>('DELETE', `/items/${id}`),
  bulk: (action: 'uncheck' | 'clear-bought' | 'clear') => request<Delta>('POST', '/items/bulk', { action }),
  importItems: (mode: 'merge' | 'replace', rows: ImportRow[]) => request<Delta>('POST', '/items/import', { mode, rows }),

  addStock: (b: Partial<Stock>) => request<Delta>('POST', '/inventory', b),
  updateStock: (id: number, b: Partial<Stock>) => request<Delta>('PATCH', `/inventory/${id}`, b),
  deleteStock: (id: number) => request<Delta>('DELETE', `/inventory/${id}`),

  addMenu: (b: Omit<Menu, 'id'>) => request<Delta>('POST', '/menus', b),
  updateMenu: (id: number, b: Partial<Omit<Menu, 'id'>>) => request<Delta>('PATCH', `/menus/${id}`, b),
  deleteMenu: (id: number) => request<Delta>('DELETE', `/menus/${id}`),
  addDishes: (menuId: number, dishes: DishInput[]) => request<Delta>('POST', `/menus/${menuId}/dishes`, { dishes }),
  updateDish: (id: number, b: Partial<DishInput>) => request<Delta>('PATCH', `/dishes/${id}`, b),
  deleteDish: (id: number) => request<Delta>('DELETE', `/dishes/${id}`),

  users: () => request<{ users: AdminUser[] }>('GET', '/users'),
  addUser: (b: { username: string; display_name: string; password: string; is_admin: boolean }) => request('POST', '/users', b),
  updateUser: (id: number, b: { active?: boolean; is_admin?: boolean; password?: string }) => request('PATCH', `/users/${id}`, b),
  changePassword: (current: string, password: string) => request('POST', '/users/me/password', { current, password }),
}
