import { fileURLToPath } from 'node:url'
import { migrate } from 'drizzle-orm/postgres-js/migrator'
import { closeDb, getDb } from './client'

/** Apply pending migrations. Used by `pnpm db:migrate`, the Docker migrate service and tests. */
export async function runMigrations(url = process.env.DATABASE_URL) {
  const migrationsFolder = fileURLToPath(new URL('../drizzle', import.meta.url))
  await migrate(getDb(url), { migrationsFolder })
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runMigrations()
    .then(() => console.log('Migrations applied'))
    .catch((err) => {
      console.error(err)
      process.exitCode = 1
    })
    .finally(closeDb)
}
