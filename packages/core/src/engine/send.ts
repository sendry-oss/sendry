/**
 * The send engine. Postgres decides what is sent and when; the queue only carries work that is
 * already decided. See docs/ARCHITECTURE.md, "The send engine".
 *
 * Every function takes `now` so tests can run a multi-day sequence on a simulated clock.
 */
import {
  and,
  asc,
  count,
  desc,
  eq,
  getDb,
  gte,
  inArray,
  isNull,
  lt,
  lte,
  notInArray,
  or,
  sql,
} from '@sendry/db'
import {
  campaign,
  campaignLead,
  campaignMailbox,
  event,
  lead,
  mailbox,
  message,
  sequenceStep,
  stepVariant,
  thread,
  type CampaignLeadState,
  type LeadStatus,
} from '@sendry/db/schema'
import { renderStep } from '../campaigns'
import { blockedSet } from '../leads'
import { mailboxServers, markMailboxError, sentTodayByMailbox } from '../mailboxes'
import { systemContext } from '../context'
import { checkBounceRate } from './bounce-guard'
import { mailProvider, SendError, type SendResult } from './provider'
import { isInWindow, randomGapMs, startOfZonedDay } from './time'
import { unsubscribeUrl } from './tokens'

type Db = ReturnType<typeof getDb>
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]
type CampaignRow = typeof campaign.$inferSelect
type MailboxRow = typeof mailbox.$inferSelect

/** Follow-ups pause when a mailbox's inbox hasn't synced for this long. */
export const REPLY_SYNC_MAX_AGE_MS = 20 * 60_000
export const MAX_SEND_ATTEMPTS = 3
/** A `queued` message with no progress for this long is re-enqueued by the sweeper. */
export const SWEEP_AFTER_MS = 2 * 60_000
/** A `sending` message this old is looked up in the Sent folder by the reconciler. */
export const RECONCILE_AFTER_MS = 10 * 60_000
/** Still not in Sent after this long: assume it was sent (never risk a duplicate). */
export const RECONCILE_GIVE_UP_MS = 60 * 60_000
/** Retry delay after a send failed every attempt. */
const FAILED_RETRY_MS = 60 * 60_000

const LEAD_STOP_STATE: Record<Exclude<LeadStatus, 'active'>, CampaignLeadState> = {
  bounced: 'bounced',
  unsubscribed: 'unsubscribed',
  do_not_contact: 'stopped',
}

// ---------------------------------------------------------------------------------------------
// Scheduler tick

export type TickResult = { queued: string[]; completedCampaigns: string[] }

/**
 * Picks due leads and creates `queued` messages for them, at most one per mailbox per tick.
 * Returns the message ids to enqueue. Safe to run concurrently: rows are claimed with
 * `FOR UPDATE SKIP LOCKED`, and the idempotency key makes a second message for the same
 * step impossible.
 */
export async function schedulerTick(now = new Date()): Promise<TickResult> {
  const db = getDb()
  await stopInactiveLeads(now)
  const completedCampaigns = await completeFinishedCampaigns(now)

  const active = await db.select().from(campaign).where(eq(campaign.status, 'active'))
  const open = await campaignsUnderLimit(
    active.filter((c) => isInWindow(c, now)),
    now,
  )
  if (open.length === 0) return { queued: [], completedCampaigns }
  const openIds = open.map((c) => c.id)

  // Active mailboxes in open campaigns whose gap has elapsed and that have nothing in flight.
  const inFlight = db
    .select({ id: message.mailboxId })
    .from(message)
    .where(and(eq(message.direction, 'outbound'), inArray(message.status, ['queued', 'sending'])))
  const boxes = await db
    .selectDistinct({ box: mailbox })
    .from(mailbox)
    .innerJoin(campaignMailbox, eq(campaignMailbox.mailboxId, mailbox.id))
    .where(
      and(
        inArray(campaignMailbox.campaignId, openIds),
        eq(mailbox.status, 'active'),
        or(isNull(mailbox.nextSendAllowedAt), lte(mailbox.nextSendAllowedAt, now)),
        notInArray(mailbox.id, inFlight),
      ),
    )
  const used = await sentTodayByMailbox(
    boxes.map((b) => ({ id: b.box.id, timezone: b.box.timezone })),
    now,
  )

  const queued: string[] = []
  for (const { box } of boxes) {
    if ((used.get(box.id) ?? 0) >= box.dailyLimit) continue
    const id = await claimNext(box, openIds, now)
    if (id) queued.push(id)
  }
  return { queued, completedCampaigns }
}

async function campaignsUnderLimit(campaigns: CampaignRow[], now: Date) {
  const limited = campaigns.filter((c) => c.dailyLimit !== null)
  if (limited.length === 0) return campaigns
  const over = new Set<string>()
  for (const c of limited) {
    const [row] = await getDb()
      .select({ n: count() })
      .from(message)
      .where(
        and(
          eq(message.campaignId, c.id),
          eq(message.direction, 'outbound'),
          inArray(message.status, ['queued', 'sending', 'sent', 'bounced']),
          gte(message.createdAt, startOfZonedDay(now, c.timezone)),
        ),
      )
    if ((row?.n ?? 0) >= c.dailyLimit!) over.add(c.id)
  }
  return campaigns.filter((c) => !over.has(c.id))
}

/** Leads that bounced, unsubscribed or were marked do-not-contact leave every campaign. */
async function stopInactiveLeads(now: Date) {
  for (const [status, state] of Object.entries(LEAD_STOP_STATE)) {
    await getDb().execute(sql`
      update ${campaignLead} cl set state = ${state}, next_send_at = null, updated_at = ${now.toISOString()}::timestamptz,
        stopped_reason = ${`Lead is ${status.replace(/_/g, ' ')}`}
      from ${lead} l
      where l.id = cl.lead_id and l.status = ${status} and cl.state in ('pending', 'waiting')`)
  }
}

/** An active campaign with leads, none of them still in the sequence, is completed. */
async function completeFinishedCampaigns(now: Date) {
  const rows = await getDb().execute<{ id: string }>(sql`
    update ${campaign} c set status = 'completed', completed_at = ${now.toISOString()}::timestamptz
    where c.status = 'active'
      and exists (select 1 from ${campaignLead} cl where cl.campaign_id = c.id)
      and not exists (select 1 from ${campaignLead} cl where cl.campaign_id = c.id
                      and cl.state in ('pending', 'in_progress', 'waiting'))
    returning c.id`)
  return rows.map((r) => r.id)
}

async function loadSteps(db: Db | Tx, campaignId: string) {
  const steps = await db
    .select({
      id: sequenceStep.id,
      position: sequenceStep.position,
      waitDays: sequenceStep.waitDays,
      threadMode: sequenceStep.threadMode,
      variantId: stepVariant.id,
      subject: stepVariant.subject,
      body: stepVariant.body,
    })
    .from(sequenceStep)
    .leftJoin(
      stepVariant,
      and(eq(stepVariant.stepId, sequenceStep.id), eq(stepVariant.active, true)),
    )
    .where(eq(sequenceStep.campaignId, campaignId))
    .orderBy(asc(sequenceStep.position))
  return steps.map((s) => ({ ...s, subject: s.subject ?? '', body: s.body ?? '' }))
}

const domainOf = (email: string) => email.slice(email.lastIndexOf('@') + 1) || 'sendry.local'

/** Claims the next due lead for one mailbox and creates its message. Returns the message id. */
async function claimNext(box: MailboxRow, openIds: string[], now: Date): Promise<string | null> {
  const db = getDb()
  try {
    return await db.transaction(async (tx) => {
      const nowSql = sql`${now.toISOString()}::timestamptz`
      // Follow-ups wait while this mailbox's replies are not being read: one could go to
      // someone who already answered. First emails can't be replied to yet, so they go on.
      const repliesCurrent =
        box.lastSyncedAt !== null &&
        now.getTime() - box.lastSyncedAt.getTime() <= REPLY_SYNC_MAX_AGE_MS
      const picked = await tx.execute<{ id: string; campaign_id: string }>(sql`
        select cl.id, cl.campaign_id from ${campaignLead} cl
        join ${campaign} c on c.id = cl.campaign_id
        join ${campaignMailbox} cm on cm.campaign_id = cl.campaign_id and cm.mailbox_id = ${box.id}
        join ${lead} l on l.id = cl.lead_id
        where cl.campaign_id in ${openIds}
          and cl.state in ('pending', 'waiting')
          and cl.next_send_at <= ${nowSql}
          and (cl.mailbox_id = ${box.id} or cl.mailbox_id is null)
          and l.status = 'active'
          and (cl.next_step = 0 or ${repliesCurrent ? sql`true` : sql`false`})
        order by case when c.follow_ups_first then (cl.next_step > 0)::int else 0 end desc,
                 cl.next_send_at asc, cl.id
        limit 1
        for update of cl skip locked`)
      const pick = picked[0]
      if (!pick) return null

      const [cl] = await tx.select().from(campaignLead).where(eq(campaignLead.id, pick.id))
      const steps = await loadSteps(tx, pick.campaign_id)
      const step = steps[cl!.nextStep]
      if (!step) {
        await tx
          .update(campaignLead)
          .set({ state: 'completed', nextSendAt: null, updatedAt: now })
          .where(eq(campaignLead.id, cl!.id))
        return null
      }
      const [l] = await tx.select().from(lead).where(eq(lead.id, cl!.leadId))

      // Follow-ups reply to the previous email in the thread.
      let inReplyTo: string | null = null
      let references: string | null = null
      if (step.position > 0 && step.threadMode === 'same') {
        const [prev] = await tx
          .select({
            id: sql<string>`coalesce(${message.serverMessageId}, ${message.messageIdHeader})`,
            refs: message.references,
          })
          .from(message)
          .where(and(eq(message.campaignLeadId, cl!.id), eq(message.status, 'sent')))
          .orderBy(desc(message.sentAt))
          .limit(1)
        if (prev) {
          inReplyTo = prev.id
          references = [prev.refs, prev.id].filter(Boolean).join(' ')
        }
      }

      const id = crypto.randomUUID()
      const rendered = renderStep({
        steps,
        position: step.position,
        lead: l!,
        sender: box,
        seed: id,
      })
      const [t] = await tx
        .insert(thread)
        .values({
          workspaceId: box.workspaceId,
          mailboxId: box.id,
          leadId: l!.id,
          campaignId: pick.campaign_id,
          subject: rendered.subject,
          lastMessageAt: now,
        })
        .onConflictDoUpdate({
          target: [thread.mailboxId, thread.leadId, thread.campaignId],
          set: { updatedAt: now },
        })
        .returning({ id: thread.id })

      await tx.insert(message).values({
        id,
        workspaceId: box.workspaceId,
        direction: 'outbound',
        status: 'queued',
        mailboxId: box.id,
        leadId: l!.id,
        campaignId: pick.campaign_id,
        campaignLeadId: cl!.id,
        stepId: step.id,
        variantId: step.variantId,
        threadId: t!.id,
        idempotencyKey: `${cl!.id}:${step.id}`,
        messageIdHeader: `<${id}@${domainOf(box.email)}>`,
        inReplyTo,
        references,
        fromEmail: box.email,
        toEmail: l!.email,
        subject: rendered.subject,
        bodyText: rendered.text,
        createdAt: now,
        updatedAt: now,
      })
      await tx
        .update(campaignLead)
        .set({ state: 'in_progress', mailboxId: box.id, updatedAt: now })
        .where(eq(campaignLead.id, cl!.id))
      return id
    })
  } catch (err) {
    // The step already has a message (a concurrent tick won): skip this lead.
    if ((err as { code?: string }).code === '23505') return null
    throw err
  }
}

// ---------------------------------------------------------------------------------------------
// Send job

export type SendOutcome =
  | 'sent'
  | 'skipped' // not queued anymore: another worker has it, or it is done
  | 'cancelled' // the lead must not get it (replied, unsubscribed, blocked)
  | 'deferred' // not now (paused, over cap, outside window): the lead goes back to waiting
  | 'retry' // transient failure, try again
  | 'failed' // gave up for now, the lead is rescheduled
  | 'bounced' // permanent recipient failure
  | 'mailbox_error' // authentication failed or the server refused the mailbox: paused
  | 'unknown' // the connection broke after the message may have been handed over

export async function sendMessage(messageId: string, now = new Date()): Promise<SendOutcome> {
  const db = getDb()
  // 1. Atomic claim. A message found in `sending` is never sent again here.
  const [claimed] = await db
    .update(message)
    .set({ status: 'sending', attempt: sql`${message.attempt} + 1`, updatedAt: now })
    .where(and(eq(message.id, messageId), eq(message.status, 'queued')))
    .returning()
  if (!claimed) return 'skipped'
  const msg = claimed

  // 2. Re-check everything that may have changed since the tick. Nothing has been sent yet, so
  // any error here puts the message back in the queue.
  try {
    return await checkAndSend(msg, now)
  } catch (err) {
    if (err instanceof Unsendable) throw err.cause
    await db
      .update(message)
      .set({ status: 'queued', error: String(err).slice(0, 1000), updatedAt: now })
      .where(and(eq(message.id, msg.id), eq(message.status, 'sending')))
    throw err
  }
}

/** Wraps errors raised after the provider was called, which must not requeue the message. */
class Unsendable extends Error {
  constructor(readonly cause: unknown) {
    super('send stage error')
  }
}

async function checkAndSend(msg: typeof message.$inferSelect, now: Date): Promise<SendOutcome> {
  const db = getDb()
  const check = await db.transaction(async (tx) => {
    const [cl] = msg.campaignLeadId
      ? await tx.select().from(campaignLead).where(eq(campaignLead.id, msg.campaignLeadId))
      : []
    const [l] = msg.leadId ? await tx.select().from(lead).where(eq(lead.id, msg.leadId)) : []
    const [c] = msg.campaignId
      ? await tx.select().from(campaign).where(eq(campaign.id, msg.campaignId))
      : []
    const [box] = await tx.select().from(mailbox).where(eq(mailbox.id, msg.mailboxId))
    if (!cl || !l || !c || !box)
      return { kind: 'cancel' as const, reason: 'Lead or campaign deleted' }

    if (l.status !== 'active') {
      return {
        kind: 'cancel' as const,
        reason: `Lead is ${l.status.replace(/_/g, ' ')}`,
        state: LEAD_STOP_STATE[l.status],
        cl,
      }
    }
    if (cl.state !== 'in_progress') return { kind: 'cancel' as const, reason: `Lead ${cl.state}` }
    const blocked = await blockedSet(systemContext(msg.workspaceId), [l.email])
    if (blocked.size) {
      return { kind: 'cancel' as const, reason: 'On the blocklist', state: 'stopped' as const, cl }
    }

    if (box.status !== 'active' || c.status !== 'active' || !isInWindow(c, now)) {
      return { kind: 'defer' as const, cl }
    }
    const used =
      (await sentTodayByMailbox([{ id: box.id, timezone: box.timezone }], now)).get(box.id) ?? 0
    // `used` includes this message (it is `sending`).
    if (used > box.dailyLimit) return { kind: 'defer' as const, cl }
    return { kind: 'send' as const, cl, box, c }
  })

  if (check.kind === 'cancel') {
    await db.transaction(async (tx) => {
      await tx
        .update(message)
        .set({ status: 'cancelled', error: check.reason, idempotencyKey: null, updatedAt: now })
        .where(eq(message.id, msg.id))
      if ('state' in check && check.state && check.cl) {
        await tx
          .update(campaignLead)
          .set({
            state: check.state,
            stoppedReason: check.reason,
            nextSendAt: null,
            updatedAt: now,
          })
          .where(eq(campaignLead.id, check.cl.id))
      }
    })
    return 'cancelled'
  }
  if (check.kind === 'defer') {
    await deferMessage(msg.id, check.cl.id, now)
    return 'deferred'
  }

  // 3. Send.
  const { box, c } = check
  const unsub = unsubscribeUrl(msg.id)
  const text = c.unsubscribeFooter
    ? `${msg.bodyText}\n\n--\nIf this isn't relevant, unsubscribe here: ${unsub}`
    : msg.bodyText
  const smtp = mailboxServers(box).smtp
  let result: SendResult
  try {
    result = await mailProvider().send(smtp, {
      from: { name: box.fromName, email: box.email },
      to: msg.toEmail,
      subject: msg.subject,
      text,
      messageId: msg.messageIdHeader,
      inReplyTo: msg.inReplyTo,
      references: msg.references,
      headers: {
        'List-Unsubscribe': `<${unsub}>`,
        'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
      },
    })
  } catch (err) {
    try {
      return await handleSendError(msg, check.cl.id, box, err, now)
    } catch (inner) {
      throw new Unsendable(inner)
    }
  }
  try {
    await markSent(msg.id, now, result.serverMessageId)
  } catch (err) {
    // Sent but not recorded: leave it in `sending` for the reconciler.
    throw new Unsendable(err)
  }
  return 'sent'
}

/** Never-sent message: delete it and put the lead back, so a later tick recreates it. */
async function deferMessage(messageId: string, campaignLeadId: string, now: Date) {
  await getDb().transaction(async (tx) => {
    await tx.delete(message).where(eq(message.id, messageId))
    await tx
      .update(campaignLead)
      .set({ state: 'waiting', updatedAt: now })
      .where(and(eq(campaignLead.id, campaignLeadId), eq(campaignLead.state, 'in_progress')))
  })
}

/** Records a sent message and advances the lead to its next step. Also used by the reconciler. */
export async function markSent(messageId: string, now: Date, serverMessageId?: string) {
  await getDb().transaction(async (tx) => {
    const [msg] = await tx
      .update(message)
      .set({
        status: 'sent',
        sentAt: now,
        error: null,
        updatedAt: now,
        ...(serverMessageId ? { serverMessageId } : {}),
      })
      .where(and(eq(message.id, messageId), eq(message.status, 'sending')))
      .returning()
    if (!msg) return
    const [box] = await tx.select().from(mailbox).where(eq(mailbox.id, msg.mailboxId))
    await tx
      .update(mailbox)
      .set({
        nextSendAllowedAt: new Date(
          now.getTime() + randomGapMs(box!.minGapSeconds, box!.maxGapSeconds),
        ),
      })
      .where(eq(mailbox.id, msg.mailboxId))
    await tx.insert(event).values({
      workspaceId: msg.workspaceId,
      type: 'sent',
      campaignId: msg.campaignId,
      leadId: msg.leadId,
      mailboxId: msg.mailboxId,
      messageId: msg.id,
      createdAt: now,
    })
    if (msg.threadId) {
      await tx.update(thread).set({ lastMessageAt: now }).where(eq(thread.id, msg.threadId))
    }
    if (!msg.campaignLeadId || !msg.campaignId) return
    const [cl] = await tx.select().from(campaignLead).where(eq(campaignLead.id, msg.campaignLeadId))
    // A reply that arrived while sending already moved the lead on: leave it.
    if (!cl || cl.state !== 'in_progress') return
    const steps = await loadSteps(tx, msg.campaignId)
    const next = steps[cl.nextStep + 1]
    await tx
      .update(campaignLead)
      .set(
        next
          ? {
              state: 'waiting',
              nextStep: cl.nextStep + 1,
              nextSendAt: new Date(now.getTime() + next.waitDays * 86_400_000),
              updatedAt: now,
            }
          : { state: 'completed', nextStep: cl.nextStep + 1, nextSendAt: null, updatedAt: now },
      )
      .where(eq(campaignLead.id, cl.id))
  })
}

async function handleSendError(
  msg: typeof message.$inferSelect,
  campaignLeadId: string,
  box: MailboxRow,
  err: unknown,
  now: Date,
): Promise<SendOutcome> {
  const e = err instanceof SendError ? err : new SendError(String(err), 'transient')
  const db = getDb()

  if (e.kind === 'auth' || e.kind === 'rejected') {
    const what = e.kind === 'auth' ? 'Sign-in failed' : 'The server refused to send'
    await markMailboxError(box.id, `${what}: ${e.message}`)
    await deferMessage(msg.id, campaignLeadId, now)
    return 'mailbox_error'
  }

  if (e.kind === 'unknown') {
    // It may have been delivered. Leave it in `sending`; the reconciler decides.
    await db
      .update(message)
      .set({ error: `Outcome unknown: ${e.message}`.slice(0, 1000), updatedAt: now })
      .where(eq(message.id, msg.id))
    return 'unknown'
  }

  if (e.kind === 'permanent') {
    await db.transaction(async (tx) => {
      await tx
        .update(message)
        .set({ status: 'bounced', error: e.message.slice(0, 1000), updatedAt: now })
        .where(eq(message.id, msg.id))
      if (msg.leadId)
        await tx.update(lead).set({ status: 'bounced' }).where(eq(lead.id, msg.leadId))
      await tx
        .update(campaignLead)
        .set({ state: 'bounced', stoppedReason: 'Hard bounce', nextSendAt: null, updatedAt: now })
        .where(eq(campaignLead.id, campaignLeadId))
      await tx.insert(event).values({
        workspaceId: msg.workspaceId,
        type: 'bounce',
        campaignId: msg.campaignId,
        leadId: msg.leadId,
        mailboxId: msg.mailboxId,
        messageId: msg.id,
        data: { kind: 'hard', smtp: e.code ?? null, message: e.message.slice(0, 500) },
        createdAt: now,
      })
    })
    await checkBounceRate({ mailboxId: msg.mailboxId, campaignId: msg.campaignId }, now)
    return 'bounced'
  }

  // Transient: retry while attempts remain; the provider did not accept the message.
  if (msg.attempt < MAX_SEND_ATTEMPTS) {
    await db
      .update(message)
      .set({ status: 'queued', error: e.message.slice(0, 1000), updatedAt: now })
      .where(eq(message.id, msg.id))
    return 'retry'
  }
  await failAndReschedule(msg.id, campaignLeadId, e.message, now)
  return 'failed'
}

/** Gives up on a message and lets a later tick try the step again with a fresh message. */
async function failAndReschedule(
  messageId: string,
  campaignLeadId: string,
  reason: string,
  now: Date,
) {
  await getDb().transaction(async (tx) => {
    await tx
      .update(message)
      .set({ status: 'failed', error: reason.slice(0, 1000), idempotencyKey: null, updatedAt: now })
      .where(eq(message.id, messageId))
    await tx
      .update(campaignLead)
      .set({
        state: 'waiting',
        nextSendAt: new Date(now.getTime() + FAILED_RETRY_MS),
        updatedAt: now,
      })
      .where(and(eq(campaignLead.id, campaignLeadId), eq(campaignLead.state, 'in_progress')))
  })
}

// ---------------------------------------------------------------------------------------------
// Sweeper and reconciler

/** `queued` messages that never reached a worker (crash between commit and enqueue). */
export async function sweepQueued(now = new Date()): Promise<string[]> {
  const rows = await getDb()
    .select({ id: message.id })
    .from(message)
    .where(
      and(
        eq(message.status, 'queued'),
        eq(message.direction, 'outbound'),
        lt(message.updatedAt, new Date(now.getTime() - SWEEP_AFTER_MS)),
      ),
    )
    .limit(1000)
  return rows.map((r) => r.id)
}

/**
 * `sending` messages whose worker died mid-send. If the Message-ID is in the mailbox's Sent
 * folder the email went out: mark it sent. If not, wait, then give up and reschedule. Never
 * resend blindly.
 */
export async function reconcileSending(now = new Date()) {
  const stale = await getDb()
    .select()
    .from(message)
    .where(
      and(
        eq(message.status, 'sending'),
        lt(message.updatedAt, new Date(now.getTime() - RECONCILE_AFTER_MS)),
      ),
    )
    .limit(200)
  const result = { sent: 0, assumed: 0, waiting: 0 }
  for (const msg of stale) {
    const [box] = await getDb().select().from(mailbox).where(eq(mailbox.id, msg.mailboxId))
    let found = false
    if (box) {
      try {
        const imap = mailboxServers(box).imap
        found = await mailProvider().findSent(imap, msg.messageIdHeader)
      } catch {
        result.waiting++
        continue
      }
    }
    if (found) {
      await markSent(msg.id, now)
      result.sent++
    } else if (now.getTime() - msg.updatedAt.getTime() > RECONCILE_GIVE_UP_MS) {
      // Some SMTP servers don't keep a Sent copy, so "not found" can't prove it wasn't
      // delivered. A duplicate is worse than a skipped step: assume it went out.
      await markSent(msg.id, now)
      await getDb()
        .update(message)
        .set({ error: 'Worker stopped mid-send; not found in Sent, assumed sent', updatedAt: now })
        .where(eq(message.id, msg.id))
      result.assumed++
    } else {
      result.waiting++
    }
  }
  return result
}
