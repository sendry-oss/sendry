import { existsSync } from 'node:fs'
import postgres from 'postgres'

/** Reset the test database once per run and apply all migrations. */
export default async function setup() {
  if (existsSync('.env')) process.loadEnvFile('.env')
  const url =
    process.env.TEST_DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/sendry_test'
  if (!/test/.test(new URL(url).pathname)) {
    throw new Error(`Refusing to reset a database whose name does not contain "test": ${url}`)
  }
  const sql = postgres(url, { max: 1, onnotice: () => {} })
  await sql.unsafe(
    'drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;',
  )
  await sql.end()

  const { runMigrations } = await import('../packages/db/src/migrate')
  const { closeDb } = await import('../packages/db/src/client')
  await runMigrations(url)
  await closeDb()
}
