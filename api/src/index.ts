import { buildApp } from './app.ts'
import { ensureInitialUsers } from './auth.ts'
import { loadConfig } from './config.ts'
import { openDb } from './db.ts'

const config = loadConfig()
const db = openDb(config.DB_FILE)
const app = buildApp({ db, config })

await ensureInitialUsers(db, config.INITIAL_USERS, (msg) => app.log.info(msg))
if (!db.prepare('SELECT 1 FROM users').get()) {
  app.log.warn(
    'No hay usuarios. Crea el primero con INITIAL_USERS=usuario:contraseña o con: node src/cli.ts user:add <usuario> --admin',
  )
}
app.log.info(`Orígenes permitidos (CORS): ${config.ALLOWED_ORIGINS.join(', ') || '(ninguno)'}`)

await app.listen({ host: config.HOST, port: config.PORT })

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, async () => {
    await app.close()
    db.close()
    process.exit(0)
  })
}
