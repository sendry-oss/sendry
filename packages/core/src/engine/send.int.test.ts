/**
 * Phase 1 exit criteria for the send engine, on a simulated clock and an in-memory mail world.
 * The SMTP adapter itself is covered against a real SMTP server in mailboxes.int.test.ts.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { and, closeDb, eq, getDb } from '@sendry/db'
import { campaign, campaignLead, lead, mailbox, message } from '@sendry/db/schema'
import { closeQueues } from '@sendry/queue'
import { signUp } from '../../../../test/helpers'
import { FakeMail } from '../../../../test/mail'
import { createAuth, type Auth } from '../auth'
import {
  addLeadsToCampaign,
  createCampaign,
  launchCampaign,
  pauseCampaign,
  saveSequence,
  setCampaignMailboxes,
  updateCampaign,
} from '../campaigns'
import { resolveContext, type Ctx } from '../context'
import { importLeads } from '../leads'
import { createMailbox, setMailboxStatus } from '../mailboxes'
import { listUserWorkspaces } from '../workspaces'
import { checkBounceRate } from './bounce-guard'
import { syncMailbox } from './inbox'
import { setMailProvider, SendError } from './provider'
import { reconcileSending, schedulerTick, sendMessage, sweepQueued } from './send'
import { isInWindow, zonedParts } from './time'

let auth: Auth
let fake: FakeMail
let restore: () => void

beforeAll(() => {
  auth = createAuth()
})
/** Mailboxes this test created; the loop syncs only these, not every mailbox in the DB. */
let testBoxes: string[] = []
beforeEach(async () => {
  testBoxes = []
  fake = new FakeMail()
  restore?.()
  restore = setMailProvider(fake)
  // The tick sees every workspace: stop campaigns left by earlier tests.
  await getDb().update(campaign).set({ status: 'paused' }).where(eq(campaign.status, 'active'))
})
afterAll(async () => {
  restore?.()
  await closeQueues()
  await closeDb()
})

async function ownerCtx(name: string): Promise<Ctx> {
  const u = await signUp(auth, name)
  const [ws] = await listUserWorkspaces(u.userId)
  return resolveContext(u.userId, ws!.id)
}

async function addMailbox(ctx: Ctx, email: string, opts: { dailyLimit?: number } = {}) {
  const box = await createMailboxRow(ctx, email, opts)
  testBoxes.push(box.id)
  return box
}

async function createMailboxRow(ctx: Ctx, email: string, opts: { dailyLimit?: number }) {
  const server = { host: 'mail.test', port: 465, secure: true, user: email, password: 'pw' }
  return createMailbox(ctx, {
    email,
    fromName: email.split('@')[0]!,
    smtp: server,
    imap: { ...server, port: 993 },
    dailyLimit: opts.dailyLimit ?? 100,
    minGapSeconds: 60,
    maxGapSeconds: 60,
    timezone: 'Europe/Berlin',
    signature: '',
  })
}

const WINDOW = {
  timezone: 'Europe/Berlin',
  sendDays: [1, 2, 3, 4, 5],
  windowStartMinute: 9 * 60,
  windowEndMinute: 17 * 60,
}

/** A ready campaign: 3 steps, given mailboxes, `n` leads. Not launched. */
async function setup(ctx: Ctx, opts: { leads: number; mailboxes: string[]; dailyLimit?: number }) {
  const boxes = []
  for (const email of opts.mailboxes) boxes.push(await addMailbox(ctx, email, opts))
  const c = await createCampaign(ctx, 'Logistics Q1')
  await updateCampaign(ctx, c.id, WINDOW)
  await saveSequence(ctx, c.id, [
    { waitDays: 0, subject: 'Freight costs at {{company}}', body: 'Hi {{firstName|there}}, one' },
    { waitDays: 2, subject: '', body: 'Following up, {{firstName|there}}' },
    { waitDays: 3, subject: '', body: 'Last note' },
  ])
  await setCampaignMailboxes(
    ctx,
    c.id,
    boxes.map((b) => b.id),
  )
  const res = await importLeads(ctx, {
    fileName: 'leads.csv',
    mapping: { Email: 'email', First: 'firstName', Company: 'company' },
    listName: `List ${c.id}`,
    rows: Array.from({ length: opts.leads }, (_, i) => ({
      Email: `lead${i}@company${i}.test`,
      First: `Lead${i}`,
      Company: `Company ${i}`,
    })),
  })
  await addLeadsToCampaign(ctx, c.id, { listId: res.listId! })
  return { campaign: c, boxes }
}

/** Runs tick + send for every step of the clock. Returns the final time. */
async function run(from: Date, until: Date, stepMs = 15 * 60_000) {
  let now = from
  while (now < until) {
    // Inboxes sync every pass, as the worker does; follow-ups wait for a current sync.
    for (const id of testBoxes) await syncMailbox(id, now).catch(() => undefined)
    // Retries and lost jobs come back through the sweeper, as BullMQ would redeliver them.
    for (const id of await sweepQueued(now)) await sendMessage(id, now)
    const { queued } = await schedulerTick(now)
    for (const id of queued) await sendMessage(id, now)
    now = new Date(now.getTime() + stepMs)
  }
  return now
}

// Monday 2027-01-04, 09:00 in Berlin.
const MONDAY_9 = new Date('2027-01-04T08:00:00Z')
const days = (d: number) => d * 86_400_000

describe('send engine', () => {
  it('sends a 3-step sequence to 50 leads exactly once per step, within windows, caps and threads', async () => {
    const ctx = await ownerCtx('Engine One')
    const { campaign: c } = await setup(ctx, {
      leads: 50,
      mailboxes: ['maya@outbound.test', 'jonah@outbound.test'],
      dailyLimit: 20,
    })
    await launchCampaign(ctx, c.id, MONDAY_9)
    await run(MONDAY_9, new Date(MONDAY_9.getTime() + days(14)))

    expect(fake.sent).toHaveLength(150)
    // Exactly one email per lead per step.
    const byLead = new Map<string, typeof fake.sent>()
    for (const m of fake.sent) byLead.set(m.to, [...(byLead.get(m.to) ?? []), m])
    expect(byLead.size).toBe(50)
    for (const msgs of byLead.values()) {
      expect(msgs).toHaveLength(3)
      // Same mailbox for the whole sequence, and follow-ups thread onto the previous email.
      expect(new Set(msgs.map((m) => m.account)).size).toBe(1)
      expect(msgs[0]!.inReplyTo).toBeFalsy()
      expect(msgs[1]!.inReplyTo).toBe(msgs[0]!.messageId)
      expect(msgs[2]!.inReplyTo).toBe(msgs[1]!.messageId)
      expect(msgs[2]!.references).toBe(`${msgs[0]!.messageId} ${msgs[1]!.messageId}`)
      expect(msgs[1]!.subject).toBe(`Re: ${msgs[0]!.subject}`)
      expect(msgs[0]!.headers?.['List-Unsubscribe']).toMatch(/^<http.*\/u\/[0-9a-f-]{36}\..+>$/)
    }

    // Every send inside the window, and no mailbox over its cap on any local day.
    const rows = await getDb().select().from(message).where(eq(message.campaignId, c.id))
    expect(rows.every((r) => r.status === 'sent')).toBe(true)
    const perBoxDay = new Map<string, number>()
    for (const r of rows) {
      expect(isInWindow(WINDOW, r.sentAt!)).toBe(true)
      const p = zonedParts(r.sentAt!, 'Europe/Berlin')
      const key = `${r.mailboxId}:${p.year}-${p.month}-${p.day}`
      perBoxDay.set(key, (perBoxDay.get(key) ?? 0) + 1)
    }
    expect(Math.max(...perBoxDay.values())).toBeLessThanOrEqual(20)

    // Waits are respected: step 2 no sooner than 2 days after step 1.
    const steps = new Map<string, Date[]>()
    for (const r of rows.sort((a, b) => +a.sentAt! - +b.sentAt!))
      steps.set(r.leadId!, [...(steps.get(r.leadId!) ?? []), r.sentAt!])
    for (const [a, b, d] of steps.values()) {
      expect(+b! - +a!).toBeGreaterThanOrEqual(days(2))
      expect(+d! - +b!).toBeGreaterThanOrEqual(days(3))
    }
    const [done] = await getDb().select().from(campaign).where(eq(campaign.id, c.id))
    expect(done!.status).toBe('completed')
  }, 180_000)

  it('never sends twice: a stalled job re-run exits on the claim, a crash mid-send is reconciled', async () => {
    const ctx = await ownerCtx('Engine Two')
    const { campaign: c } = await setup(ctx, { leads: 2, mailboxes: ['a@outbound.test'] })
    await launchCampaign(ctx, c.id, MONDAY_9)

    // Second worker picks up the same job after the first has claimed it.
    const { queued } = await schedulerTick(MONDAY_9)
    expect(queued).toHaveLength(1)
    const [first, second] = await Promise.all([
      sendMessage(queued[0]!, MONDAY_9),
      sendMessage(queued[0]!, MONDAY_9),
    ])
    expect([first, second].sort()).toEqual(['sent', 'skipped'])
    expect(await sendMessage(queued[0]!, MONDAY_9)).toBe('skipped')
    expect(fake.sent).toHaveLength(1)

    // Crash after the provider accepted, before the database recorded it.
    const t2 = new Date(MONDAY_9.getTime() + 5 * 60_000)
    const { queued: next } = await schedulerTick(t2)
    fake.afterAccept = () => new Promise<void>(() => {}) // the process dies here
    void sendMessage(next[0]!, t2)
    await new Promise((r) => setTimeout(r, 200))
    fake.afterAccept = undefined
    expect(fake.sent).toHaveLength(2)

    // Restart: the tick must not pick the lead again, the sweeper ignores `sending`, and a
    // retried job exits on the claim.
    const later = new Date(t2.getTime() + 3 * 60_000)
    expect((await schedulerTick(later)).queued).toEqual([])
    expect(await sweepQueued(later)).toEqual([])
    expect(await sendMessage(next[0]!, later)).toBe('skipped')

    // The reconciler finds it in Sent and records it; nothing is resent.
    const recon = await reconcileSending(new Date(t2.getTime() + 11 * 60_000))
    expect(recon.sent).toBe(1)
    const [row] = await getDb().select().from(message).where(eq(message.id, next[0]!))
    expect(row!.status).toBe('sent')
    await run(t2, new Date(t2.getTime() + days(1)))
    expect(fake.sent.filter((m) => m.to === row!.toEmail)).toHaveLength(1)
  })

  it('re-enqueues a queued message lost between commit and enqueue', async () => {
    const ctx = await ownerCtx('Engine Three')
    const { campaign: c } = await setup(ctx, { leads: 1, mailboxes: ['b@outbound.test'] })
    await launchCampaign(ctx, c.id, MONDAY_9)
    const { queued } = await schedulerTick(MONDAY_9)
    // The enqueue never happened. Within the sweep delay nothing is picked up again.
    expect(await sweepQueued(new Date(MONDAY_9.getTime() + 60_000))).toEqual([])
    expect((await schedulerTick(new Date(MONDAY_9.getTime() + 60_000))).queued).toEqual([])
    const swept = await sweepQueued(new Date(MONDAY_9.getTime() + 3 * 60_000))
    expect(swept).toEqual(queued)
    expect(await sendMessage(swept[0]!, new Date(MONDAY_9.getTime() + 3 * 60_000))).toBe('sent')
  })

  it('stops a lead on a hard bounce and retries transient failures', async () => {
    const ctx = await ownerCtx('Engine Four')
    const { campaign: c } = await setup(ctx, { leads: 2, mailboxes: ['c@outbound.test'] })
    await launchCampaign(ctx, c.id, MONDAY_9)
    fake.failures.set('lead0@company0.test', new SendError('550 No such user', 'permanent', 550))
    fake.failures.set('lead1@company1.test', new SendError('421 Try later', 'transient', 421))

    await run(MONDAY_9, new Date(MONDAY_9.getTime() + days(10)), 5 * 60_000)
    const [bounced] = await getDb()
      .select()
      .from(lead)
      .where(and(eq(lead.email, 'lead0@company0.test'), eq(lead.workspaceId, ctx.workspaceId)))
    expect(bounced!.status).toBe('bounced')
    expect(fake.sent.filter((m) => m.to === 'lead0@company0.test')).toHaveLength(0)
    const [cl] = await getDb()
      .select()
      .from(campaignLead)
      .where(eq(campaignLead.leadId, bounced!.id))
    expect(cl!.state).toBe('bounced')
    // The transient failure was retried and the whole sequence still went out once.
    expect(fake.sent.filter((m) => m.to === 'lead1@company1.test')).toHaveLength(3)
  })

  it('pausing stops sends within one tick, and deferred leads send after resume', async () => {
    const ctx = await ownerCtx('Engine Five')
    const { campaign: c, boxes } = await setup(ctx, { leads: 3, mailboxes: ['d@outbound.test'] })
    await launchCampaign(ctx, c.id, MONDAY_9)

    // Paused between tick and send: the message is dropped and the lead goes back to waiting.
    const { queued } = await schedulerTick(MONDAY_9)
    await setMailboxStatus(ctx, boxes[0]!.id, 'paused')
    expect(await sendMessage(queued[0]!, MONDAY_9)).toBe('deferred')
    expect(await getDb().select().from(message).where(eq(message.id, queued[0]!))).toEqual([])
    // While paused, ticks create nothing.
    expect((await schedulerTick(new Date(MONDAY_9.getTime() + 60_000))).queued).toEqual([])

    await setMailboxStatus(ctx, boxes[0]!.id, 'active')
    const t = new Date(MONDAY_9.getTime() + 2 * 60_000)
    await run(t, new Date(t.getTime() + 60 * 60_000), 2 * 60_000)
    expect(new Set(fake.sent.map((m) => m.to)).size).toBe(3)

    // Pausing the campaign stops the next tick.
    await pauseCampaign(ctx, c.id)
    const before = fake.sent.length
    await run(new Date(MONDAY_9.getTime() + days(2)), new Date(MONDAY_9.getTime() + days(9)))
    expect(fake.sent.length).toBe(before)
  })

  it('pauses the mailbox on an authentication failure without losing the lead', async () => {
    const ctx = await ownerCtx('Engine Six')
    const { campaign: c, boxes } = await setup(ctx, { leads: 1, mailboxes: ['e@outbound.test'] })
    await launchCampaign(ctx, c.id, MONDAY_9)
    const { queued } = await schedulerTick(MONDAY_9)
    fake.badPasswords.add('pw')
    expect(await sendMessage(queued[0]!, MONDAY_9)).toBe('mailbox_error')
    const [box] = await getDb().select().from(mailbox).where(eq(mailbox.id, boxes[0]!.id))
    expect(box).toMatchObject({ status: 'error' })
    const [cl] = await getDb().select().from(campaignLead).where(eq(campaignLead.campaignId, c.id))
    expect(cl).toMatchObject({ state: 'waiting', nextStep: 0 })
  })

  it('pauses the mailbox, not the lead, when the server refuses the mailbox or the message', async () => {
    const ctx = await ownerCtx('Engine Seven')
    const { boxes, campaign: c } = await setup(ctx, { leads: 1, mailboxes: ['f@outbound.test'] })
    await launchCampaign(ctx, c.id, MONDAY_9)
    fake.failures.set(
      'lead0@company0.test',
      new SendError('550 Daily quota exceeded', 'rejected', 550),
    )
    const { queued } = await schedulerTick(MONDAY_9)
    expect(await sendMessage(queued[0]!, MONDAY_9)).toBe('mailbox_error')
    const [box] = await getDb().select().from(mailbox).where(eq(mailbox.id, boxes[0]!.id))
    expect(box!.status).toBe('error')
    const [l] = await getDb()
      .select()
      .from(lead)
      .where(and(eq(lead.email, 'lead0@company0.test'), eq(lead.workspaceId, ctx.workspaceId)))
    expect(l!.status).toBe('active')
  })

  it('never retries a send whose outcome is unknown', async () => {
    const ctx = await ownerCtx('Engine Eight')
    const { campaign: c } = await setup(ctx, { leads: 1, mailboxes: ['g@outbound.test'] })
    await launchCampaign(ctx, c.id, MONDAY_9)
    fake.failures.set('lead0@company0.test', new SendError('Connection closed', 'unknown'))
    const { queued } = await schedulerTick(MONDAY_9)
    expect(await sendMessage(queued[0]!, MONDAY_9)).toBe('unknown')
    // Nothing picks it up again: not the tick, the sweeper or a redelivered job.
    const later = new Date(MONDAY_9.getTime() + 30 * 60_000)
    expect((await schedulerTick(later)).queued).toEqual([])
    expect(await sweepQueued(later)).toEqual([])
    expect(await sendMessage(queued[0]!, later)).toBe('skipped')
    // Not in Sent: the reconciler waits, then assumes it went out rather than resending.
    expect((await reconcileSending(later)).waiting).toBe(1)
    const muchLater = new Date(MONDAY_9.getTime() + 2 * 3600_000)
    expect((await reconcileSending(muchLater)).assumed).toBe(1)
    const [row] = await getDb().select().from(message).where(eq(message.id, queued[0]!))
    expect(row!.status).toBe('sent')
    expect(fake.sent).toHaveLength(0)
  })

  it('puts the message back in the queue when it fails before reaching the server', async () => {
    const ctx = await ownerCtx('Engine Nine')
    const { boxes, campaign: c } = await setup(ctx, { leads: 1, mailboxes: ['h@outbound.test'] })
    await launchCampaign(ctx, c.id, MONDAY_9)
    const { queued } = await schedulerTick(MONDAY_9)
    const [good] = await getDb().select().from(mailbox).where(eq(mailbox.id, boxes[0]!.id))
    await getDb().update(mailbox).set({ credentials: 'corrupt' }).where(eq(mailbox.id, good!.id))
    await expect(sendMessage(queued[0]!, MONDAY_9)).rejects.toThrow()
    const [row] = await getDb().select().from(message).where(eq(message.id, queued[0]!))
    expect(row!.status).toBe('queued')
    await getDb()
      .update(mailbox)
      .set({ credentials: good!.credentials })
      .where(eq(mailbox.id, good!.id))
    expect(await sendMessage(queued[0]!, MONDAY_9)).toBe('sent')
  })

  it('threads follow-ups on the Message-ID the server assigned', async () => {
    const ctx = await ownerCtx('Engine Ten')
    const { campaign: c } = await setup(ctx, { leads: 1, mailboxes: ['i@outbound.test'] })
    fake.rewriteMessageIds = true
    await launchCampaign(ctx, c.id, MONDAY_9)
    await run(MONDAY_9, new Date(MONDAY_9.getTime() + days(4)))
    expect(fake.sent).toHaveLength(2)
    expect(fake.sent[1]!.inReplyTo).toBe(`<srv.${fake.sent[0]!.messageId.slice(1, -1)}>`)
  })

  it('pauses the mailbox and campaign when hard bounces pass 3% of 100 sends', async () => {
    const ctx = await ownerCtx('Engine Eleven')
    const { boxes, campaign: c } = await setup(ctx, { leads: 1, mailboxes: ['j@outbound.test'] })
    await launchCampaign(ctx, c.id, MONDAY_9)
    const box = boxes[0]!
    const row = (i: number, status: 'sent' | 'bounced') => ({
      workspaceId: ctx.workspaceId,
      direction: 'outbound' as const,
      status,
      mailboxId: box.id,
      campaignId: c.id,
      messageIdHeader: `<history-${i}@outbound.test>`,
      fromEmail: box.email,
      toEmail: `past${i}@lead.test`,
      sentAt: MONDAY_9,
    })
    // 3 bounces in 100 is exactly 3%: not over the line.
    await getDb()
      .insert(message)
      .values(Array.from({ length: 100 }, (_, i) => row(i, i < 3 ? 'bounced' : 'sent')))
    expect(await checkBounceRate({ mailboxId: box.id, campaignId: c.id }, MONDAY_9)).toEqual({})

    // One more hard bounce through the real send path tips it over.
    fake.failures.set('lead0@company0.test', new SendError('550 No such user', 'permanent', 550))
    const { queued } = await schedulerTick(MONDAY_9)
    expect(await sendMessage(queued[0]!, MONDAY_9)).toBe('bounced')
    const [b] = await getDb().select().from(mailbox).where(eq(mailbox.id, box.id))
    expect(b!.status).toBe('paused')
    expect(b!.statusReason).toMatch(/4 of 101 emails bounced/)
    const [camp] = await getDb().select().from(campaign).where(eq(campaign.id, c.id))
    expect(camp!.status).toBe('paused')
  })

  it('holds follow-ups while a mailbox cannot read its replies', async () => {
    const ctx = await ownerCtx('Engine Twelve')
    const { boxes, campaign: c } = await setup(ctx, { leads: 1, mailboxes: ['k@outbound.test'] })
    await launchCampaign(ctx, c.id, MONDAY_9)
    await run(MONDAY_9, new Date(MONDAY_9.getTime() + 30 * 60_000))
    expect(fake.sent).toHaveLength(1)
    // Step 2 is due, but the inbox last synced an hour ago: nothing goes out.
    const due = new Date(MONDAY_9.getTime() + days(2) + 60 * 60_000)
    await getDb()
      .update(mailbox)
      .set({ lastSyncedAt: new Date(due.getTime() - 60 * 60_000) })
      .where(eq(mailbox.id, boxes[0]!.id))
    expect((await schedulerTick(due)).queued).toEqual([])
    // Once replies are read again, it sends.
    await syncMailbox(boxes[0]!.id, due)
    expect((await schedulerTick(due)).queued).toHaveLength(1)
  })
})
