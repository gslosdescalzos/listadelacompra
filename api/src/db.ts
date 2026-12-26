import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

export type DB = DatabaseSync

// Cada entrada es una migración; se aplican en orden y no se cambian una vez publicadas.
const MIGRATIONS: string[] = [
  `
  CREATE TABLE users (
    id            INTEGER PRIMARY KEY,
    username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
    display_name  TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    is_admin      INTEGER NOT NULL DEFAULT 0,
    active        INTEGER NOT NULL DEFAULT 1,
    created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );

  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    expires_at TEXT NOT NULL
  );
  CREATE INDEX sessions_user ON sessions(user_id);

  -- Número de versión de los datos compartidos: sube uno con cada cambio (ver live.ts).
  CREATE TABLE revision (id INTEGER PRIMARY KEY CHECK (id = 1), rev INTEGER NOT NULL);
  INSERT INTO revision (id, rev) VALUES (1, 1);

  -- key: nombre sin tildes ni mayúsculas. Une cada producto de la lista con lo que hay en el inventario.
  CREATE TABLE items (
    id       INTEGER PRIMARY KEY AUTOINCREMENT,
    key      TEXT NOT NULL UNIQUE,
    name     TEXT NOT NULL,
    quantity TEXT NOT NULL DEFAULT '',
    note     TEXT NOT NULL DEFAULT '',
    color    TEXT NOT NULL DEFAULT '' CHECK (color IN ('','amarillo','rojo')),
    bought   INTEGER NOT NULL DEFAULT 0,
    sort     INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE inventory (
    id       INTEGER PRIMARY KEY AUTOINCREMENT,
    key      TEXT NOT NULL UNIQUE,
    name     TEXT NOT NULL,
    quantity TEXT NOT NULL DEFAULT '',
    note     TEXT NOT NULL DEFAULT ''
  );

  CREATE TABLE menus (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    name       TEXT NOT NULL,
    start_date TEXT NOT NULL,
    days       INTEGER NOT NULL CHECK (days BETWEEN 1 AND 31),
    people     TEXT NOT NULL DEFAULT '[]',
    alerts     TEXT NOT NULL DEFAULT '[]'
  );

  -- day: 0 es el primer día del menú, así al cambiar la fecha de inicio se mueve todo.
  CREATE TABLE dishes (
    id      INTEGER PRIMARY KEY AUTOINCREMENT,
    menu_id INTEGER NOT NULL REFERENCES menus(id) ON DELETE CASCADE,
    day     INTEGER NOT NULL,
    meal    TEXT NOT NULL CHECK (meal IN ('desayuno','almuerzo','merienda','cena')),
    name    TEXT NOT NULL,
    note    TEXT NOT NULL DEFAULT '',
    color   TEXT NOT NULL DEFAULT '' CHECK (color IN ('','amarillo','rojo'))
  );
  CREATE INDEX dishes_menu ON dishes(menu_id, day);
  `,
]

export function openDb(file: string): DB {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true })
  const db = new DatabaseSync(file)
  // synchronous = NORMAL con WAL: menos escrituras en la tarjeta SD, sin riesgo de corrupción.
  db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;')
  migrate(db)
  return db
}

function migrate(db: DB) {
  const { user_version } = db.prepare('PRAGMA user_version').get() as { user_version: number }
  for (let v = user_version; v < MIGRATIONS.length; v++) {
    db.exec('BEGIN')
    try {
      db.exec(MIGRATIONS[v]!)
      db.exec(`PRAGMA user_version = ${v + 1}`)
      db.exec('COMMIT')
    } catch (err) {
      db.exec('ROLLBACK')
      throw err
    }
  }
}

export function tx<T>(db: DB, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE')
  try {
    const out = fn()
    db.exec('COMMIT')
    return out
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
}
