import {
  index,
  integer,
  jsonb,
  pgTable,
  text,
  uniqueIndex,
  uuid,
  boolean,
} from 'drizzle-orm/pg-core'
import { workspace } from './auth'
import { campaign, campaignLead, sequenceStep, stepVariant } from './campaigns'
import { lead } from './leads'
import { mailbox } from './mailboxes'
import { id, timestamps, tstz } from './_helpers'

export const MESSAGE_STATUSES = [
  'queued',
  'sending',
  'sent',
  'cancelled',
  'failed',
  'bounced',
  'received',
] as const
export type MessageStatus = (typeof MESSAGE_STATUSES)[number]
export type InboundKind = 'reply' | 'bounce' | 'auto_reply' | 'unsubscribe' | 'other'

/** One conversation between a mailbox and a lead. The unified inbox (Phase 2) reads these. */
export const thread = pgTable(
  'threads',
  {
    id: id(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    mailboxId: uuid()
      .notNull()
      .references(() => mailbox.id, { onDelete: 'cascade' }),
    leadId: uuid()
      .notNull()
      .references(() => lead.id, { onDelete: 'cascade' }),
    campaignId: uuid().references(() => campaign.id, { onDelete: 'set null' }),
    subject: text().notNull().default(''),
    lastMessageAt: tstz().notNull().defaultNow(),
    unread: boolean().notNull().default(false),
    label: text(),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('threads_mailbox_lead_campaign_uq').on(t.mailboxId, t.leadId, t.campaignId),
    index('threads_workspace_last_idx').on(t.workspaceId, t.lastMessageAt),
  ],
)

/**
 * Every email sent or received. Outbound rows are the send engine's ledger: `idempotencyKey`
 * (campaign lead + step) is unique, so a step can produce at most one email. The RFC
 * `Message-ID` is generated when the row is created, before sending, so a crash between the SMTP
 * accept and the DB update can be reconciled by looking the id up.
 */
export const message = pgTable(
  'messages',
  {
    id: id(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    direction: text().$type<'outbound' | 'inbound'>().notNull(),
    status: text().$type<MessageStatus>().notNull(),
    mailboxId: uuid()
      .notNull()
      .references(() => mailbox.id, { onDelete: 'cascade' }),
    leadId: uuid().references(() => lead.id, { onDelete: 'set null' }),
    campaignId: uuid().references(() => campaign.id, { onDelete: 'set null' }),
    campaignLeadId: uuid().references(() => campaignLead.id, { onDelete: 'set null' }),
    stepId: uuid().references(() => sequenceStep.id, { onDelete: 'set null' }),
    variantId: uuid().references(() => stepVariant.id, { onDelete: 'set null' }),
    threadId: uuid().references(() => thread.id, { onDelete: 'set null' }),
    idempotencyKey: text(),
    messageIdHeader: text().notNull(),
    /** Message-ID the sending server assigned when it replaced ours (Microsoft 365, SES). */
    serverMessageId: text(),
    inReplyTo: text(),
    references: text(),
    fromEmail: text().notNull(),
    toEmail: text().notNull(),
    subject: text().notNull().default(''),
    bodyText: text().notNull().default(''),
    inboundKind: text().$type<InboundKind>(),
    attempt: integer().notNull().default(0),
    error: text(),
    sentAt: tstz(),
    receivedAt: tstz(),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('messages_idempotency_uq').on(t.idempotencyKey),
    index('messages_message_id_idx').on(t.messageIdHeader),
    index('messages_server_message_id_idx').on(t.serverMessageId),
    index('messages_mailbox_sent_idx').on(t.mailboxId, t.sentAt),
    index('messages_status_updated_idx').on(t.status, t.updatedAt),
    index('messages_campaign_idx').on(t.campaignId, t.status),
  ],
)

export const EVENT_TYPES = ['sent', 'reply', 'bounce', 'auto_reply', 'unsubscribe'] as const
export type EventType = (typeof EVENT_TYPES)[number]

/** Append-only activity log that analytics and webhooks read. */
export const event = pgTable(
  'events',
  {
    id: id(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    type: text().$type<EventType>().notNull(),
    campaignId: uuid().references(() => campaign.id, { onDelete: 'set null' }),
    leadId: uuid().references(() => lead.id, { onDelete: 'set null' }),
    mailboxId: uuid().references(() => mailbox.id, { onDelete: 'set null' }),
    messageId: uuid().references(() => message.id, { onDelete: 'set null' }),
    data: jsonb().$type<Record<string, unknown>>(),
    createdAt: tstz().defaultNow().notNull(),
  },
  (t) => [
    index('events_campaign_type_idx').on(t.campaignId, t.type, t.createdAt),
    index('events_workspace_created_idx').on(t.workspaceId, t.createdAt),
  ],
)
