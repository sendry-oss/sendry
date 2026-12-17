import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import * as schema from './schema'

export type Database = PostgresJsDatabase<typeof schema>

type Cached = { db: Database; sql: postgres.Sql }
const globalForDb = globalThis as unknown as { __sendryDb?: Map<string, Cached> }

/**
 * One connection pool per process and URL. Cached on globalThis so Next.js dev reloads
 * don't leak pools.
 */
export function getDb(url = process.env.DATABASE_URL): Database {
  return getConnection(url).db
}

export function getConnection(url = process.env.DATABASE_URL): Cached {
  if (!url) throw new Error('DATABASE_URL is not set')
  globalForDb.__sendryDb ??= new Map()
  let entry = globalForDb.__sendryDb.get(url)
  if (!entry) {
    const sql = postgres(url, {
      max: Number(process.env.DATABASE_POOL_SIZE ?? 10),
      onnotice: () => {},
    })
    entry = { sql, db: drizzle(sql, { schema, casing: 'snake_case' }) }
    globalForDb.__sendryDb.set(url, entry)
  }
  return entry
}

export async function closeDb() {
  const map = globalForDb.__sendryDb
  if (!map) return
  await Promise.all([...map.values()].map((e) => e.sql.end({ timeout: 5 })))
  map.clear()
}
