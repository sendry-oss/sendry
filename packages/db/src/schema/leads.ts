import {
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'
import { user, workspace } from './auth'
import { id, timestamps, tstz } from './_helpers'

export const LEAD_STATUSES = ['active', 'bounced', 'unsubscribed', 'do_not_contact'] as const
export type LeadStatus = (typeof LEAD_STATUSES)[number]

/** A person you may email. `email` is stored lowercased and is unique per workspace. */
export const lead = pgTable(
  'leads',
  {
    id: id(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    email: text().notNull(),
    firstName: text(),
    lastName: text(),
    company: text(),
    title: text(),
    website: text(),
    phone: text(),
    timezone: text(),
    customFields: jsonb().$type<Record<string, string>>().notNull().default({}),
    status: text().$type<LeadStatus>().notNull().default('active'),
    verification: text()
      .$type<'unknown' | 'valid' | 'risky' | 'invalid'>()
      .notNull()
      .default('unknown'),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('leads_workspace_email_uq').on(t.workspaceId, t.email),
    index('leads_workspace_created_idx').on(t.workspaceId, t.createdAt),
  ],
)

export const leadList = pgTable(
  'lead_lists',
  {
    id: id(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    name: text().notNull(),
    createdAt: tstz().defaultNow().notNull(),
  },
  (t) => [uniqueIndex('lead_lists_workspace_name_uq').on(t.workspaceId, t.name)],
)

export const leadListMember = pgTable(
  'lead_list_members',
  {
    listId: uuid()
      .notNull()
      .references(() => leadList.id, { onDelete: 'cascade' }),
    leadId: uuid()
      .notNull()
      .references(() => lead.id, { onDelete: 'cascade' }),
    workspaceId: uuid()
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    createdAt: tstz().defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.listId, t.leadId] })],
)

/** Never email these: an exact address, or every address at a domain. */
export const blocklistEntry = pgTable(
  'blocklist',
  {
    id: id(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    value: text().notNull(),
    kind: text().$type<'email' | 'domain'>().notNull(),
    reason: text(),
    createdAt: tstz().defaultNow().notNull(),
  },
  (t) => [uniqueIndex('blocklist_workspace_value_uq').on(t.workspaceId, t.value)],
)

export type ImportMapping = Record<string, string>
export type ImportRowError = { row: number; message: string }

export const leadImport = pgTable('imports', {
  id: id(),
  workspaceId: uuid()
    .notNull()
    .references(() => workspace.id, { onDelete: 'cascade' }),
  fileName: text().notNull(),
  listId: uuid().references(() => leadList.id, { onDelete: 'set null' }),
  createdBy: uuid().references(() => user.id, { onDelete: 'set null' }),
  mapping: jsonb().$type<ImportMapping>().notNull(),
  total: integer().notNull().default(0),
  created: integer().notNull().default(0),
  updated: integer().notNull().default(0),
  skipped: integer().notNull().default(0),
  errors: jsonb().$type<ImportRowError[]>().notNull().default([]),
  ...timestamps,
})
