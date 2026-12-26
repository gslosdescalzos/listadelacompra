// Gestión de usuarios desde la terminal (también dentro de Docker):
//   node src/cli.ts user:add <usuario> [--admin] [--name "Nombre visible"]   (pide la contraseña)
//   node src/cli.ts user:password <usuario>
//   node src/cli.ts user:rename <usuario> <usuario nuevo>   (misma contraseña y permisos)
//   node src/cli.ts user:list
import { createInterface } from 'node:readline/promises'
import { createUser, hashPassword, passwordProblem, userExists, usernameProblem } from './auth.ts'
import { loadConfig } from './config.ts'
import { openDb } from './db.ts'

const [cmd, username, ...rest] = process.argv.slice(2)
const config = loadConfig()
const db = openDb(config.DB_FILE)

async function askPassword(): Promise<string> {
  if (process.env.PASSWORD) return process.env.PASSWORD
  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true })
  // Oculta lo que se escribe.
  const out = rl as unknown as { _writeToOutput: (s: string) => void; output: NodeJS.WriteStream }
  let muted = false
  out._writeToOutput = (s: string) => {
    if (!muted || s.includes('\n')) out.output.write(s)
  }
  const q = async (prompt: string) => {
    process.stdout.write(prompt)
    muted = true
    const a = await rl.question('')
    muted = false
    return a
  }
  const p1 = await q('Contraseña: ')
  const p2 = await q('Repítela: ')
  rl.close()
  if (p1 !== p2) throw new Error('Las contraseñas no coinciden')
  return p1
}

function flag(name: string): string | undefined {
  const i = rest.indexOf(name)
  return i >= 0 ? rest[i + 1] : undefined
}

try {
  switch (cmd) {
    case 'user:add': {
      if (!username) throw new Error('Uso: user:add <usuario> [--admin] [--name "Nombre"]')
      if (userExists(db, username)) throw new Error(`Ya existe el usuario ${username}`)
      const isAdmin = rest.includes('--admin') || !db.prepare('SELECT 1 FROM users').get()
      await createUser(db, { username, password: await askPassword(), displayName: flag('--name'), isAdmin })
      console.log(`Usuario ${username} creado${isAdmin ? ' (administrador)' : ''}.`)
      break
    }
    case 'user:password': {
      if (!username || !userExists(db, username)) throw new Error('Uso: user:password <usuario existente>')
      const password = await askPassword()
      const problem = passwordProblem(password)
      if (problem) throw new Error(problem)
      db.prepare('UPDATE users SET password_hash = ?, active = 1 WHERE username = ?').run(await hashPassword(password), username)
      db.prepare('DELETE FROM sessions WHERE user_id = (SELECT id FROM users WHERE username = ?)').run(username)
      console.log(`Contraseña de ${username} cambiada.`)
      break
    }
    case 'user:rename': {
      const next = rest[0]
      if (!username || !next || !userExists(db, username)) throw new Error('Uso: user:rename <usuario existente> <usuario nuevo>')
      const problem = usernameProblem(next)
      if (problem) throw new Error(problem)
      if (next.toLowerCase() !== username.toLowerCase() && userExists(db, next)) throw new Error(`Ya existe el usuario ${next}`)
      // Si el nombre visible era el propio usuario, cambia con él.
      db.prepare(
        'UPDATE users SET display_name = CASE WHEN display_name = username THEN ? ELSE display_name END, username = ? WHERE username = ?',
      ).run(next, next, username)
      console.log(`${username} ahora entra como ${next}.`)
      break
    }
    case 'user:list': {
      console.table(db.prepare('SELECT username, display_name, is_admin, active, created_at FROM users ORDER BY username').all())
      break
    }
    default:
      console.log('Comandos: user:add <usuario> [--admin] [--name "Nombre"] | user:password <usuario> | user:rename <usuario> <nuevo> | user:list')
  }
} catch (err) {
  console.error((err as Error).message)
  process.exitCode = 1
} finally {
  db.close()
}
