import { sql } from 'drizzle-orm'
import { timestamp, uuid } from 'drizzle-orm/pg-core'

export const id = () =>
  uuid()
    .default(sql`gen_random_uuid()`)
    .primaryKey()

export const tstz = () => timestamp({ withTimezone: true, mode: 'date' })

export const timestamps = {
  createdAt: tstz().defaultNow().notNull(),
  updatedAt: tstz()
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
}
