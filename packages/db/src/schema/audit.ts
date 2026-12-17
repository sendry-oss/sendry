import { index, jsonb, pgTable, text, uuid } from 'drizzle-orm/pg-core'
import { workspace } from './auth'
import { id, tstz } from './_helpers'

/** Append-only record of every mutation, by people, API keys and AI agents alike. */
export const auditLog = pgTable(
  'audit_log',
  {
    id: id(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    actorType: text().$type<'user' | 'api_key' | 'system' | 'agent'>().notNull(),
    actorId: uuid(),
    action: text().notNull(),
    targetType: text(),
    targetId: text(),
    data: jsonb().$type<Record<string, unknown>>(),
    ipAddress: text(),
    createdAt: tstz().defaultNow().notNull(),
  },
  (t) => [index('audit_log_workspace_created_idx').on(t.workspaceId, t.createdAt)],
)
