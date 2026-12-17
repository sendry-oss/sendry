import {
  boolean,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'
import { workspace } from './auth'
import { lead } from './leads'
import { mailbox } from './mailboxes'
import { id, timestamps, tstz } from './_helpers'

export const CAMPAIGN_STATUSES = ['draft', 'active', 'paused', 'completed', 'archived'] as const
export type CampaignStatus = (typeof CAMPAIGN_STATUSES)[number]

export const campaign = pgTable(
  'campaigns',
  {
    id: id(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    name: text().notNull(),
    status: text().$type<CampaignStatus>().notNull().default('draft'),
    statusReason: text(),
    /** IANA timezone for the sending window and days. */
    timezone: text().notNull().default('UTC'),
    /** Days of week the campaign may send on, 0 = Sunday. */
    sendDays: integer()
      .array()
      .notNull()
      .default(sql`'{1,2,3,4,5}'::integer[]`),
    /** Sending window in minutes after local midnight, [start, end). */
    windowStartMinute: integer().notNull().default(540),
    windowEndMinute: integer().notNull().default(1020),
    /** Max emails per day across the campaign (null: only mailbox caps apply). */
    dailyLimit: integer(),
    stopOnReply: boolean().notNull().default(true),
    followUpsFirst: boolean().notNull().default(true),
    unsubscribeFooter: boolean().notNull().default(true),
    startedAt: tstz(),
    completedAt: tstz(),
    ...timestamps,
  },
  (t) => [index('campaigns_workspace_status_idx').on(t.workspaceId, t.status)],
)

export const campaignMailbox = pgTable(
  'campaign_mailboxes',
  {
    campaignId: uuid()
      .notNull()
      .references(() => campaign.id, { onDelete: 'cascade' }),
    mailboxId: uuid()
      .notNull()
      .references(() => mailbox.id, { onDelete: 'cascade' }),
    workspaceId: uuid()
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    weight: integer().notNull().default(1),
  },
  (t) => [primaryKey({ columns: [t.campaignId, t.mailboxId] })],
)

export const sequenceStep = pgTable(
  'sequence_steps',
  {
    id: id(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    campaignId: uuid()
      .notNull()
      .references(() => campaign.id, { onDelete: 'cascade' }),
    /** 0-based order. */
    position: integer().notNull(),
    /** Days to wait after the previous step (ignored for the first step). */
    waitDays: integer().notNull().default(3),
    /** Follow-ups reply in the same thread unless set to 'new'. */
    threadMode: text().$type<'same' | 'new'>().notNull().default('same'),
    ...timestamps,
  },
  (t) => [uniqueIndex('sequence_steps_campaign_position_uq').on(t.campaignId, t.position)],
)

/** Subject and body for a step. One per step in Phase 1; A/B variants arrive in Phase 2. */
export const stepVariant = pgTable('step_variants', {
  id: id(),
  workspaceId: uuid()
    .notNull()
    .references(() => workspace.id, { onDelete: 'cascade' }),
  stepId: uuid()
    .notNull()
    .references(() => sequenceStep.id, { onDelete: 'cascade' }),
  subject: text().notNull().default(''),
  body: text().notNull().default(''),
  weight: integer().notNull().default(1),
  active: boolean().notNull().default(true),
  ...timestamps,
})

export const CAMPAIGN_LEAD_STATES = [
  'pending',
  'in_progress',
  'waiting',
  'completed',
  'replied',
  'bounced',
  'unsubscribed',
  'stopped',
  'failed',
] as const
export type CampaignLeadState = (typeof CAMPAIGN_LEAD_STATES)[number]

/** Per-lead state machine inside a campaign. */
export const campaignLead = pgTable(
  'campaign_leads',
  {
    id: id(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    campaignId: uuid()
      .notNull()
      .references(() => campaign.id, { onDelete: 'cascade' }),
    leadId: uuid()
      .notNull()
      .references(() => lead.id, { onDelete: 'cascade' }),
    state: text().$type<CampaignLeadState>().notNull().default('pending'),
    /** Position of the next step to send. */
    nextStep: integer().notNull().default(0),
    nextSendAt: tstz(),
    /** Sticky: every step goes from the same mailbox so follow-ups thread. */
    mailboxId: uuid().references(() => mailbox.id, { onDelete: 'set null' }),
    stoppedReason: text(),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('campaign_leads_campaign_lead_uq').on(t.campaignId, t.leadId),
    index('campaign_leads_due_idx')
      .on(t.campaignId, t.nextSendAt)
      .where(sql`state in ('pending', 'waiting')`),
    index('campaign_leads_lead_idx').on(t.leadId),
  ],
)
