import { z } from 'zod'
import {
  and,
  asc,
  count,
  desc,
  eq,
  getDb,
  getTableColumns,
  inArray,
  isNull,
  notInArray,
  sql,
} from '@sendry/db'
import {
  campaign,
  campaignLead,
  campaignMailbox,
  lead,
  leadListMember,
  mailbox,
  message,
  sequenceStep,
  stepVariant,
  type CampaignStatus,
} from '@sendry/db/schema'
import { recordAudit } from './audit'
import { requireRole, type Ctx } from './context'
import { notFound, SendryError } from './errors'
import { mailProvider } from './engine/provider'
import { leadVariables, missingVariables, renderTemplate } from './engine/template'
import { isValidTimeZone } from './engine/time'
import { mailboxServers } from './mailboxes'

// ---------------------------------------------------------------------------------------------
// Campaign CRUD

export async function createCampaign(ctx: Ctx, name: string, opts: { timezone?: string } = {}) {
  requireRole(ctx, 'member')
  const clean = z.string().trim().min(1, 'Name is required').max(120).parse(name)
  const tz = opts.timezone && isValidTimeZone(opts.timezone) ? opts.timezone : 'UTC'
  return getDb().transaction(async (tx) => {
    const [row] = await tx
      .insert(campaign)
      .values({ workspaceId: ctx.workspaceId, name: clean, timezone: tz })
      .returning()
    // Start with an opener and two follow-ups, the shape most cold sequences take.
    const steps = await tx
      .insert(sequenceStep)
      .values(
        [0, 3, 4].map((waitDays, position) => ({
          workspaceId: ctx.workspaceId,
          campaignId: row!.id,
          position,
          waitDays,
        })),
      )
      .returning()
    await tx
      .insert(stepVariant)
      .values(steps.map((s) => ({ workspaceId: ctx.workspaceId, stepId: s.id })))
    await recordAudit(ctx, 'campaign.created', { type: 'campaign', id: row!.id })
    return row!
  })
}

async function loadCampaign(ctx: Ctx, id: string) {
  const [row] = await getDb()
    .select()
    .from(campaign)
    .where(and(eq(campaign.id, id), eq(campaign.workspaceId, ctx.workspaceId)))
  if (!row) throw notFound('Campaign')
  return row
}

export async function getSequence(ctx: Ctx, campaignId: string) {
  const steps = await getDb()
    .select()
    .from(sequenceStep)
    .where(
      and(eq(sequenceStep.campaignId, campaignId), eq(sequenceStep.workspaceId, ctx.workspaceId)),
    )
    .orderBy(asc(sequenceStep.position))
  if (steps.length === 0) return []
  const variants = await getDb()
    .select()
    .from(stepVariant)
    .where(
      inArray(
        stepVariant.stepId,
        steps.map((s) => s.id),
      ),
    )
    .orderBy(asc(stepVariant.createdAt))
  return steps.map((s) => {
    const v = variants.find((x) => x.stepId === s.id && x.active)
    return { ...s, subject: v?.subject ?? '', body: v?.body ?? '', variantId: v?.id ?? null }
  })
}
export type SequenceStepView = Awaited<ReturnType<typeof getSequence>>[number]

export async function getCampaign(ctx: Ctx, id: string) {
  const row = await loadCampaign(ctx, id)
  const [steps, boxes, stats] = await Promise.all([
    getSequence(ctx, id),
    getDb()
      .select({ mailboxId: campaignMailbox.mailboxId })
      .from(campaignMailbox)
      .where(eq(campaignMailbox.campaignId, id)),
    campaignStats(ctx, [id]),
  ])
  return {
    ...row,
    steps,
    mailboxIds: boxes.map((b) => b.mailboxId),
    stats: stats.get(id) ?? emptyStats(),
  }
}
export type CampaignDetail = Awaited<ReturnType<typeof getCampaign>>

const emptyStats = () => ({
  leads: 0,
  active: 0,
  completed: 0,
  sent: 0,
  replied: 0,
  bounced: 0,
  unsubscribed: 0,
})
export type CampaignStats = ReturnType<typeof emptyStats>

/** Per-campaign lead states and message outcomes. */
export async function campaignStats(ctx: Ctx, ids: string[]) {
  const out = new Map<string, CampaignStats>()
  if (ids.length === 0) return out
  for (const id of ids) out.set(id, emptyStats())
  const db = getDb()
  const [states, sends] = await Promise.all([
    db
      .select({ campaignId: campaignLead.campaignId, state: campaignLead.state, n: count() })
      .from(campaignLead)
      .where(
        and(eq(campaignLead.workspaceId, ctx.workspaceId), inArray(campaignLead.campaignId, ids)),
      )
      .groupBy(campaignLead.campaignId, campaignLead.state),
    db
      .select({ campaignId: message.campaignId, n: count() })
      .from(message)
      .where(
        and(
          eq(message.workspaceId, ctx.workspaceId),
          inArray(message.campaignId, ids),
          eq(message.direction, 'outbound'),
          inArray(message.status, ['sent', 'bounced']),
        ),
      )
      .groupBy(message.campaignId),
  ])
  for (const r of states) {
    const s = out.get(r.campaignId)!
    s.leads += r.n
    if (['pending', 'in_progress', 'waiting'].includes(r.state)) s.active += r.n
    if (r.state === 'completed') s.completed += r.n
    if (r.state === 'replied') s.replied += r.n
    if (r.state === 'bounced') s.bounced += r.n
    if (r.state === 'unsubscribed') s.unsubscribed += r.n
  }
  for (const r of sends) if (r.campaignId) out.get(r.campaignId)!.sent = r.n
  return out
}

export async function listCampaigns(ctx: Ctx) {
  const rows = await getDb()
    .select()
    .from(campaign)
    .where(and(eq(campaign.workspaceId, ctx.workspaceId), sql`${campaign.status} <> 'archived'`))
    .orderBy(desc(campaign.createdAt))
  const ids = rows.map((r) => r.id)
  const [stats, stepCounts] = await Promise.all([
    campaignStats(ctx, ids),
    ids.length
      ? getDb()
          .select({ campaignId: sequenceStep.campaignId, n: count() })
          .from(sequenceStep)
          .where(inArray(sequenceStep.campaignId, ids))
          .groupBy(sequenceStep.campaignId)
      : [],
  ])
  const steps = new Map(stepCounts.map((r) => [r.campaignId, r.n]))
  return rows.map((r) => ({ ...r, stats: stats.get(r.id)!, stepCount: steps.get(r.id) ?? 0 }))
}

export const campaignSettingsInput = z
  .object({
    name: z.string().trim().min(1).max(120),
    timezone: z.string().refine(isValidTimeZone, 'Unknown timezone'),
    sendDays: z.array(z.number().int().min(0).max(6)).min(1, 'Pick at least one day').max(7),
    windowStartMinute: z.number().int().min(0).max(1439),
    windowEndMinute: z.number().int().min(1).max(1440),
    dailyLimit: z.number().int().min(1).max(100_000).nullable(),
    stopOnReply: z.boolean(),
    followUpsFirst: z.boolean(),
    unsubscribeFooter: z.boolean(),
  })
  .partial()
export type CampaignSettingsInput = z.input<typeof campaignSettingsInput>

export async function updateCampaign(ctx: Ctx, id: string, raw: CampaignSettingsInput) {
  requireRole(ctx, 'member')
  const input = campaignSettingsInput.parse(raw)
  const current = await loadCampaign(ctx, id)
  const start = input.windowStartMinute ?? current.windowStartMinute
  const end = input.windowEndMinute ?? current.windowEndMinute
  if (start >= end) throw new SendryError('invalid_input', 'The window must end after it starts')
  const days = input.sendDays ? [...new Set(input.sendDays)].sort() : undefined
  const [row] = await getDb()
    .update(campaign)
    .set({ ...input, ...(days ? { sendDays: days } : {}) })
    .where(and(eq(campaign.id, id), eq(campaign.workspaceId, ctx.workspaceId)))
    .returning()
  return row!
}

// ---------------------------------------------------------------------------------------------
// Sequence

export const sequenceInput = z
  .array(
    z.object({
      waitDays: z.number().int().min(0).max(365),
      subject: z.string().max(500),
      body: z.string().max(50_000),
      threadMode: z.enum(['same', 'new']).default('same'),
    }),
  )
  .min(1, 'A sequence needs at least one step')
  .max(20)
export type SequenceInput = z.input<typeof sequenceInput>

/**
 * Replaces the sequence. Steps keep their ids by position, so leads already past a step are not
 * affected, and emails already sent keep pointing at the step they came from.
 */
export async function saveSequence(ctx: Ctx, campaignId: string, raw: SequenceInput) {
  requireRole(ctx, 'member')
  const steps = sequenceInput.parse(raw)
  const c = await loadCampaign(ctx, campaignId)
  await getDb().transaction(async (tx) => {
    const existing = await tx
      .select()
      .from(sequenceStep)
      .where(eq(sequenceStep.campaignId, campaignId))
      .orderBy(asc(sequenceStep.position))
    // Leads mid-sequence point at steps by position: adding or removing steps while sending
    // would make them skip or repeat one. Wording and waits can change any time.
    if (c.status === 'active' && steps.length !== existing.length) {
      throw new SendryError(
        'conflict',
        'Pause the campaign before adding or removing steps. You can edit the wording while it runs.',
      )
    }
    for (const [position, s] of steps.entries()) {
      const cur = existing[position]
      let stepId: string
      if (cur) {
        stepId = cur.id
        await tx
          .update(sequenceStep)
          .set({ waitDays: position === 0 ? 0 : s.waitDays, threadMode: s.threadMode })
          .where(eq(sequenceStep.id, cur.id))
      } else {
        const [row] = await tx
          .insert(sequenceStep)
          .values({
            workspaceId: ctx.workspaceId,
            campaignId,
            position,
            waitDays: position === 0 ? 0 : s.waitDays,
            threadMode: s.threadMode,
          })
          .returning({ id: sequenceStep.id })
        stepId = row!.id
      }
      const [variant] = await tx
        .select({ id: stepVariant.id })
        .from(stepVariant)
        .where(and(eq(stepVariant.stepId, stepId), eq(stepVariant.active, true)))
        .limit(1)
      if (variant) {
        await tx
          .update(stepVariant)
          .set({ subject: s.subject, body: s.body })
          .where(eq(stepVariant.id, variant.id))
      } else {
        await tx
          .insert(stepVariant)
          .values({ workspaceId: ctx.workspaceId, stepId, subject: s.subject, body: s.body })
      }
    }
    const extra = existing.slice(steps.length).map((s) => s.id)
    if (extra.length) await tx.delete(sequenceStep).where(inArray(sequenceStep.id, extra))
  })
  return getSequence(ctx, campaignId)
}

// ---------------------------------------------------------------------------------------------
// Mailboxes and leads

export async function setCampaignMailboxes(ctx: Ctx, campaignId: string, mailboxIds: string[]) {
  requireRole(ctx, 'member')
  await loadCampaign(ctx, campaignId)
  const ids = z.array(z.uuid()).max(500).parse(mailboxIds)
  const owned = ids.length
    ? await getDb()
        .select({ id: mailbox.id })
        .from(mailbox)
        .where(and(eq(mailbox.workspaceId, ctx.workspaceId), inArray(mailbox.id, ids)))
    : []
  await getDb().transaction(async (tx) => {
    await tx.delete(campaignMailbox).where(eq(campaignMailbox.campaignId, campaignId))
    if (owned.length) {
      await tx
        .insert(campaignMailbox)
        .values(owned.map((m) => ({ campaignId, mailboxId: m.id, workspaceId: ctx.workspaceId })))
    }
    // Leads stuck to a removed mailbox would never be picked again: let another one take them.
    // Their next follow-up comes from the new mailbox.
    const kept = owned.map((m) => m.id)
    await tx
      .update(campaignLead)
      .set({ mailboxId: null })
      .where(
        and(
          eq(campaignLead.campaignId, campaignId),
          inArray(campaignLead.state, ['pending', 'waiting']),
          kept.length ? notInArray(campaignLead.mailboxId, kept) : sql`true`,
        ),
      )
  })
}

/**
 * Adds leads by list or id. Leads already in the campaign, and leads that are bounced,
 * unsubscribed or do-not-contact, are skipped. Returns how many were added.
 */
export async function addLeadsToCampaign(
  ctx: Ctx,
  campaignId: string,
  source: { listId?: string; leadIds?: string[] },
  now = new Date(),
) {
  requireRole(ctx, 'member')
  const c = await loadCampaign(ctx, campaignId)
  if (c.status === 'completed' || c.status === 'archived') {
    throw new SendryError('invalid_input', 'This campaign has ended')
  }
  const db = getDb()
  const conditions = [eq(lead.workspaceId, ctx.workspaceId), eq(lead.status, 'active')]
  if (source.listId) {
    conditions.push(
      inArray(
        lead.id,
        db
          .select({ id: leadListMember.leadId })
          .from(leadListMember)
          .where(
            and(
              eq(leadListMember.listId, source.listId),
              eq(leadListMember.workspaceId, ctx.workspaceId),
            ),
          ),
      ),
    )
  } else if (source.leadIds?.length) {
    conditions.push(inArray(lead.id, source.leadIds.slice(0, 10_000)))
  } else {
    return 0
  }
  // Drafts get their send time at launch; running campaigns pick new leads up next tick.
  const nextSendAt = c.status === 'active' ? now : null
  const ids = await db
    .select({ id: lead.id })
    .from(lead)
    .where(and(...conditions))
  let added = 0
  for (let i = 0; i < ids.length; i += 1000) {
    const rows = await db
      .insert(campaignLead)
      .values(
        ids.slice(i, i + 1000).map((l) => ({
          workspaceId: ctx.workspaceId,
          campaignId,
          leadId: l.id,
          nextSendAt,
        })),
      )
      .onConflictDoNothing()
      .returning({ id: campaignLead.id })
    added += rows.length
  }
  return added
}

export async function removeLeadsFromCampaign(ctx: Ctx, campaignId: string, leadIds: string[]) {
  requireRole(ctx, 'member')
  await loadCampaign(ctx, campaignId)
  if (leadIds.length === 0) return
  await getDb()
    .update(campaignLead)
    .set({ state: 'stopped', stoppedReason: 'Removed from the campaign', nextSendAt: null })
    .where(
      and(
        eq(campaignLead.campaignId, campaignId),
        eq(campaignLead.workspaceId, ctx.workspaceId),
        inArray(campaignLead.leadId, leadIds),
        inArray(campaignLead.state, ['pending', 'waiting']),
      ),
    )
}

export async function listCampaignLeads(
  ctx: Ctx,
  campaignId: string,
  opts: { limit?: number; offset?: number } = {},
) {
  await loadCampaign(ctx, campaignId)
  return getDb()
    .select({
      id: campaignLead.id,
      leadId: lead.id,
      email: lead.email,
      firstName: lead.firstName,
      lastName: lead.lastName,
      company: lead.company,
      state: campaignLead.state,
      nextStep: campaignLead.nextStep,
      nextSendAt: campaignLead.nextSendAt,
      mailboxEmail: mailbox.email,
      stoppedReason: campaignLead.stoppedReason,
      updatedAt: campaignLead.updatedAt,
    })
    .from(campaignLead)
    .innerJoin(lead, eq(lead.id, campaignLead.leadId))
    .leftJoin(mailbox, eq(mailbox.id, campaignLead.mailboxId))
    .where(
      and(eq(campaignLead.campaignId, campaignId), eq(campaignLead.workspaceId, ctx.workspaceId)),
    )
    .orderBy(desc(campaignLead.updatedAt), asc(campaignLead.id))
    .limit(Math.min(opts.limit ?? 100, 500))
    .offset(opts.offset ?? 0)
}

// ---------------------------------------------------------------------------------------------
// Launch, pause, resume

/** What stops a campaign from launching, in the order a person should fix it. */
export async function launchProblems(ctx: Ctx, id: string): Promise<string[]> {
  const c = await getCampaign(ctx, id)
  const problems: string[] = []
  const first = c.steps[0]
  if (!first?.subject.trim()) problems.push('Write a subject for the first email')
  c.steps.forEach((s, i) => {
    if (!s.body.trim()) problems.push(`Write the body of email ${i + 1}`)
    if (i > 0 && s.threadMode === 'new' && !s.subject.trim())
      problems.push(`Email ${i + 1} starts a new thread, so it needs a subject`)
  })
  const activeBoxes = c.mailboxIds.length
    ? await getDb()
        .select({ id: mailbox.id })
        .from(mailbox)
        .where(and(inArray(mailbox.id, c.mailboxIds), eq(mailbox.status, 'active')))
    : []
  if (activeBoxes.length === 0) problems.push('Choose at least one active mailbox')
  if (c.stats.leads === 0) problems.push('Add leads')
  return problems
}

export async function launchCampaign(ctx: Ctx, id: string, now = new Date()) {
  requireRole(ctx, 'member')
  const c = await loadCampaign(ctx, id)
  if (c.status === 'active') return
  if (c.status === 'completed' || c.status === 'archived') {
    throw new SendryError('invalid_input', 'This campaign has ended')
  }
  const problems = await launchProblems(ctx, id)
  if (problems.length) throw new SendryError('invalid_input', problems[0]!, { problems })
  await getDb().transaction(async (tx) => {
    await tx
      .update(campaign)
      .set({ status: 'active', statusReason: null, startedAt: c.startedAt ?? now })
      .where(eq(campaign.id, id))
    await tx
      .update(campaignLead)
      .set({ nextSendAt: now })
      .where(
        and(
          eq(campaignLead.campaignId, id),
          eq(campaignLead.state, 'pending'),
          isNull(campaignLead.nextSendAt),
        ),
      )
  })
  await recordAudit(ctx, c.status === 'paused' ? 'campaign.resumed' : 'campaign.launched', {
    type: 'campaign',
    id,
  })
}

export async function pauseCampaign(ctx: Ctx, id: string, reason = 'Paused by a teammate') {
  requireRole(ctx, 'member')
  const c = await loadCampaign(ctx, id)
  if (c.status !== 'active') return
  await setCampaignStatus(id, 'paused', reason)
  await recordAudit(ctx, 'campaign.paused', { type: 'campaign', id })
}

export async function archiveCampaign(ctx: Ctx, id: string) {
  requireRole(ctx, 'member')
  await loadCampaign(ctx, id)
  await setCampaignStatus(id, 'archived', null)
  await recordAudit(ctx, 'campaign.archived', { type: 'campaign', id })
}

export async function setCampaignStatus(id: string, status: CampaignStatus, reason: string | null) {
  await getDb()
    .update(campaign)
    .set({
      status,
      statusReason: reason,
      ...(status === 'completed' ? { completedAt: new Date() } : {}),
    })
    .where(eq(campaign.id, id))
}

// ---------------------------------------------------------------------------------------------
// Rendering, preview and test sends

export type RenderedEmail = { subject: string; text: string; missing: string[] }

/**
 * Renders one step for one lead. Follow-ups in the same thread reuse the first subject as
 * "Re: …" when their own subject is empty. `seed` keeps spintax stable for a message.
 */
export function renderStep(opts: {
  steps: { subject: string; body: string; threadMode: 'same' | 'new' }[]
  position: number
  lead: Parameters<typeof leadVariables>[0]
  sender: { fromName: string; email: string; signature: string }
  seed: string
}): RenderedEmail {
  const step = opts.steps[opts.position]!
  const vars = {
    ...leadVariables(opts.lead),
    senderName: opts.sender.fromName,
    senderFirstName: opts.sender.fromName.split(' ')[0],
    senderEmail: opts.sender.email,
  }
  let subjectTemplate = step.subject
  if (opts.position > 0 && step.threadMode === 'same' && !subjectTemplate.trim()) {
    const first = opts.steps[0]!.subject
    subjectTemplate = /^re:/i.test(first) ? first : `Re: ${first}`
  }
  const subject = renderTemplate(subjectTemplate, vars, `${opts.seed}:s`)
    .replace(/\s+/g, ' ')
    .trim()
  let text = renderTemplate(step.body, vars, `${opts.seed}:b`).trim()
  if (opts.sender.signature.trim()) text += `\n\n${opts.sender.signature.trim()}`
  const missing = [
    ...new Set([...missingVariables(subjectTemplate, vars), ...missingVariables(step.body, vars)]),
  ]
  return { subject, text, missing }
}

export async function previewStep(ctx: Ctx, campaignId: string, position: number, leadId?: string) {
  const c = await getCampaign(ctx, campaignId)
  if (!c.steps[position]) throw notFound('Step')
  const [l] = leadId
    ? await getDb()
        .select()
        .from(lead)
        .where(and(eq(lead.id, leadId), eq(lead.workspaceId, ctx.workspaceId)))
    : await getDb()
        .select(getTableColumns(lead))
        .from(campaignLead)
        .innerJoin(lead, eq(lead.id, campaignLead.leadId))
        .where(eq(campaignLead.campaignId, campaignId))
        .limit(1)
  const [box] = c.mailboxIds.length
    ? await getDb().select().from(mailbox).where(inArray(mailbox.id, c.mailboxIds)).limit(1)
    : []
  const sampleLead = l ?? {
    email: 'dana@larkspur.co',
    firstName: 'Dana',
    lastName: 'Okafor',
    company: 'Larkspur',
    title: 'Head of Operations',
    customFields: {},
  }
  return {
    lead: { email: sampleLead.email, firstName: sampleLead.firstName ?? null, example: !l },
    ...renderStep({
      steps: c.steps,
      position,
      lead: sampleLead,
      sender: box ?? { fromName: 'You', email: 'you@example.com', signature: '' },
      seed: `preview:${campaignId}:${position}`,
    }),
  }
}

/** Sends one step to any address from one of the campaign's mailboxes. Not tracked. */
export async function sendTestEmail(
  ctx: Ctx,
  campaignId: string,
  input: { position: number; to: string; mailboxId: string; leadId?: string },
) {
  requireRole(ctx, 'member')
  const to = z.email('Enter a valid email address').parse(input.to.trim())
  const [box] = await getDb()
    .select()
    .from(mailbox)
    .where(and(eq(mailbox.id, input.mailboxId), eq(mailbox.workspaceId, ctx.workspaceId)))
  if (!box) throw notFound('Mailbox')
  const preview = await previewStep(ctx, campaignId, input.position, input.leadId)
  const domain = box.email.split('@')[1] ?? 'sendry.local'
  await mailProvider().send(mailboxServers(box).smtp, {
    from: { name: box.fromName, email: box.email },
    to,
    subject: `[Test] ${preview.subject}`,
    text: preview.text,
    messageId: `<test.${crypto.randomUUID()}@${domain}>`,
  })
  await recordAudit(ctx, 'campaign.test_sent', { type: 'campaign', id: campaignId }, { to })
}
