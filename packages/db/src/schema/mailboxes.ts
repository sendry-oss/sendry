import {
  bigint,
  index,
  integer,
  pgTable,
  text,
  uniqueIndex,
  uuid,
  boolean,
} from 'drizzle-orm/pg-core'
import { workspace } from './auth'
import { id, timestamps, tstz } from './_helpers'

export const MAILBOX_STATUSES = ['active', 'paused', 'error'] as const
export type MailboxStatus = (typeof MAILBOX_STATUSES)[number]

/**
 * A sending mailbox. Credentials are one encrypted JSON blob (see `@sendry/config` crypto) and
 * are never returned to clients. The send window clock (`nextSendAllowedAt`) and the daily cap
 * day boundary (`timezone`) live here because a mailbox is shared by campaigns.
 */
export const mailbox = pgTable(
  'mailboxes',
  {
    id: id(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    provider: text().$type<'smtp_imap'>().default('smtp_imap').notNull(),
    email: text().notNull(),
    fromName: text().notNull().default(''),
    smtpHost: text().notNull(),
    smtpPort: integer().notNull(),
    smtpSecure: boolean().notNull(),
    smtpUser: text().notNull(),
    imapHost: text().notNull(),
    imapPort: integer().notNull(),
    imapSecure: boolean().notNull(),
    imapUser: text().notNull(),
    /** Encrypted `{ smtpPassword, imapPassword }`. */
    credentials: text().notNull(),
    dailyLimit: integer().notNull().default(30),
    minGapSeconds: integer().notNull().default(300),
    maxGapSeconds: integer().notNull().default(720),
    timezone: text().notNull().default('UTC'),
    signature: text().notNull().default(''),
    status: text().$type<MailboxStatus>().notNull().default('active'),
    statusReason: text(),
    nextSendAllowedAt: tstz(),
    imapUidValidity: bigint({ mode: 'number' }),
    imapLastUid: bigint({ mode: 'number' }),
    lastSyncedAt: tstz(),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('mailboxes_workspace_email_uq').on(t.workspaceId, t.email),
    index('mailboxes_status_idx').on(t.status),
  ],
)
