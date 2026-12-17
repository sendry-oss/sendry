import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { and, closeDb, eq, getDb } from '@sendry/db'
import { campaign, campaignLead, event, lead, mailbox, message } from '@sendry/db/schema'
import { closeQueues } from '@sendry/queue'
import { dsnEml, replyEml } from '../../../../test/eml'
import { signUp } from '../../../../test/helpers'
import { FakeMail } from '../../../../test/mail'
import { createAuth, type Auth } from '../auth'
import {
  addLeadsToCampaign,
  createCampaign,
  launchCampaign,
  saveSequence,
  setCampaignMailboxes,
  updateCampaign,
} from '../campaigns'
import { resolveContext, type Ctx } from '../context'
import { importLeads } from '../leads'
import { createMailbox } from '../mailboxes'
import { listUserWorkspaces } from '../workspaces'
import { syncMailbox } from './inbox'
import { setMailProvider } from './provider'
import { schedulerTick, sendMessage, sweepQueued } from './send'
import { unsubscribeToken } from './tokens'
import { unsubscribeByToken } from './unsubscribe'

let auth: Auth
let fake: FakeMail
let restore: () => void
beforeAll(() => {
  auth = createAuth()
})
beforeEach(async () => {
  fake = new FakeMail()
  restore?.()
  restore = setMailProvider(fake)
  await getDb().update(campaign).set({ status: 'paused' }).where(eq(campaign.status, 'active'))
})
afterAll(async () => {
  restore?.()
  await closeQueues()
  await closeDb()
})

const MONDAY_9 = new Date('2027-01-04T08:00:00Z')
const days = (d: number) => d * 86_400_000

async function setup(name: string, leads: string[]) {
  const u = await signUp(auth, name)
  const [ws] = await listUserWorkspaces(u.userId)
  const ctx: Ctx = await resolveContext(u.userId, ws!.id)
  const email = `${name.toLowerCase().replace(/\W/g, '')}@outbound.test`
  const server = { host: 'mail.test', port: 465, secure: true, user: email, password: 'pw' }
  const box = await createMailbox(ctx, {
    email,
    fromName: 'Maya Reyes',
    smtp: server,
    imap: { ...server, port: 993 },
    dailyLimit: 100,
    minGapSeconds: 60,
    maxGapSeconds: 60,
    timezone: 'Europe/Berlin',
    signature: '',
  })
  const c = await createCampaign(ctx, 'Q1')
  await updateCampaign(ctx, c.id, { timezone: 'Europe/Berlin', sendDays: [0, 1, 2, 3, 4, 5, 6] })
  await saveSequence(ctx, c.id, [
    { waitDays: 0, subject: 'Freight costs', body: 'One' },
    { waitDays: 2, subject: '', body: 'Two' },
    { waitDays: 2, subject: '', body: 'Three' },
  ])
  await setCampaignMailboxes(ctx, c.id, [box.id])
  const res = await importLeads(ctx, {
    fileName: 'x.csv',
    mapping: { Email: 'email' },
    listName: 'L',
    rows: leads.map((Email) => ({ Email })),
  })
  await addLeadsToCampaign(ctx, c.id, { listId: res.listId! })
  await launchCampaign(ctx, c.id, MONDAY_9)
  return { ctx, box, campaign: c }
}

async function run(boxId: string, from: Date, until: Date) {
  let now = from
  while (now < until) {
    await syncMailbox(boxId, now)
    for (const id of await sweepQueued(now)) await sendMessage(id, now)
    for (const id of (await schedulerTick(now)).queued) await sendMessage(id, now)
    now = new Date(now.getTime() + 15 * 60_000)
  }
}

const stateOf = async (campaignId: string, email: string) => {
  const [row] = await getDb()
    .select({ state: campaignLead.state, status: lead.status })
    .from(campaignLead)
    .innerJoin(lead, eq(lead.id, campaignLead.leadId))
    .where(and(eq(campaignLead.campaignId, campaignId), eq(lead.email, email)))
  return row
}

describe('inbox sync', () => {
  it('stops steps 2 and 3 when a lead replies to step 1, and keeps going for the others', async () => {
    const { box, campaign: c } = await setup('Inbox One', [
      'dana@larkspur.test',
      'priya@coldfront.test',
    ])
    await run(box.id, MONDAY_9, new Date(MONDAY_9.getTime() + 60 * 60_000))
    const first = fake.sent.find((m) => m.to === 'dana@larkspur.test')!
    fake.deliver(
      box.email,
      replyEml({
        from: 'Dana Okafor <dana@larkspur.test>',
        to: box.email,
        subject: `Re: ${first.subject}`,
        inReplyTo: first.messageId,
      }),
    )
    await run(
      box.id,
      new Date(MONDAY_9.getTime() + 60 * 60_000),
      new Date(MONDAY_9.getTime() + days(6)),
    )

    expect(fake.sent.filter((m) => m.to === 'dana@larkspur.test')).toHaveLength(1)
    expect(fake.sent.filter((m) => m.to === 'priya@coldfront.test')).toHaveLength(3)
    expect(await stateOf(c.id, 'dana@larkspur.test')).toMatchObject({ state: 'replied' })
    const replies = await getDb()
      .select()
      .from(event)
      .where(and(eq(event.campaignId, c.id), eq(event.type, 'reply')))
    expect(replies).toHaveLength(1)
    // Syncing again does not double-count.
    await getDb().update(mailbox).set({ imapLastUid: 0 }).where(eq(mailbox.id, box.id))
    await syncMailbox(box.id, new Date(MONDAY_9.getTime() + days(7)))
    expect(
      await getDb()
        .select()
        .from(event)
        .where(and(eq(event.campaignId, c.id), eq(event.type, 'reply'))),
    ).toHaveLength(1)
  })

  it('matches a reply without threading headers by sender, and cancels a queued follow-up', async () => {
    const { box, campaign: c } = await setup('Inbox Two', ['marcus@tidewater.test'])
    await run(box.id, MONDAY_9, new Date(MONDAY_9.getTime() + days(2) - 60_000))
    // Step 2 is queued but not sent yet when the reply arrives.
    const at = new Date(MONDAY_9.getTime() + days(2) + 30 * 60_000)
    await syncMailbox(box.id, at)
    const { queued } = await schedulerTick(at)
    expect(queued).toHaveLength(1)
    fake.deliver(
      box.email,
      replyEml({
        from: 'marcus@tidewater.test',
        to: box.email,
        subject: 'Interested',
        body: 'Call me',
      }),
    )
    await syncMailbox(box.id, new Date(MONDAY_9.getTime() + days(2) + 31 * 60_000))
    expect(
      await sendMessage(queued[0]!, new Date(MONDAY_9.getTime() + days(2) + 32 * 60_000)),
    ).toBe('skipped')
    expect(fake.sent).toHaveLength(1)
    expect(await stateOf(c.id, 'marcus@tidewater.test')).toMatchObject({ state: 'replied' })
  })

  it('handles bounces, out-of-office and unsubscribe replies', async () => {
    const { box, campaign: c } = await setup('Inbox Three', [
      'gone@lead.test',
      'away@lead.test',
      'stop@lead.test',
    ])
    await run(box.id, MONDAY_9, new Date(MONDAY_9.getTime() + 60 * 60_000))
    const sentTo = (to: string) => fake.sent.find((m) => m.to === to)!
    fake.deliver(
      box.email,
      dsnEml({
        to: box.email,
        failed: 'gone@lead.test',
        originalId: sentTo('gone@lead.test').messageId,
      }),
    )
    fake.deliver(
      box.email,
      replyEml({
        from: 'away@lead.test',
        to: box.email,
        subject: 'Automatic reply: Freight costs',
        inReplyTo: sentTo('away@lead.test').messageId,
        headers: 'Auto-Submitted: auto-replied',
        body: 'I am out of the office until Monday.',
      }),
    )
    fake.deliver(
      box.email,
      replyEml({
        from: 'stop@lead.test',
        to: box.email,
        subject: 'Re: Freight costs',
        inReplyTo: sentTo('stop@lead.test').messageId,
        body: 'Unsubscribe please\n\n> One',
      }),
    )
    await run(
      box.id,
      new Date(MONDAY_9.getTime() + 60 * 60_000),
      new Date(MONDAY_9.getTime() + days(6)),
    )

    expect(await stateOf(c.id, 'gone@lead.test')).toMatchObject({
      state: 'bounced',
      status: 'bounced',
    })
    expect(await stateOf(c.id, 'stop@lead.test')).toMatchObject({
      state: 'unsubscribed',
      status: 'unsubscribed',
    })
    // An out-of-office does not stop the sequence.
    expect(fake.sent.filter((m) => m.to === 'away@lead.test')).toHaveLength(3)
    expect(fake.sent.filter((m) => m.to === 'gone@lead.test')).toHaveLength(1)
    expect(fake.sent.filter((m) => m.to === 'stop@lead.test')).toHaveLength(1)
    const [bounced] = await getDb()
      .select()
      .from(message)
      .where(and(eq(message.campaignId, c.id), eq(message.toEmail, 'gone@lead.test')))
    expect(bounced!.status).toBe('bounced')
  })

  it('unsubscribes from a signed link, once, and rejects forged tokens', async () => {
    const { box, campaign: c } = await setup('Inbox Four', ['ines@lead.test'])
    await run(box.id, MONDAY_9, new Date(MONDAY_9.getTime() + 30 * 60_000))
    const [msg] = await getDb().select().from(message).where(eq(message.campaignId, c.id))
    const token = unsubscribeToken(msg!.id)
    expect(await unsubscribeByToken(`${msg!.id}.forged`)).toEqual({ ok: false, reason: 'invalid' })
    expect(await unsubscribeByToken(token)).toMatchObject({ ok: true, already: false })
    expect(await unsubscribeByToken(token)).toMatchObject({ ok: true, already: true })
    await run(
      box.id,
      new Date(MONDAY_9.getTime() + 30 * 60_000),
      new Date(MONDAY_9.getTime() + days(6)),
    )
    expect(fake.sent).toHaveLength(1)
    expect(await stateOf(c.id, 'ines@lead.test')).toMatchObject({ state: 'unsubscribed' })
  })

  it('skips an email it cannot store and still reads the ones after it', async () => {
    const { box, campaign: c } = await setup('Inbox Five', ['ola@lead.test'])
    await run(box.id, MONDAY_9, new Date(MONDAY_9.getTime() + 30 * 60_000))
    const first = fake.sent[0]!
    // NUL bytes are stripped, so this one is stored too.
    fake.deliver(
      box.email,
      replyEml({
        from: 'ola@lead.test',
        to: box.email,
        subject: 'Re: x',
        body: 'odd\u0000bytes',
        inReplyTo: first.messageId,
      }),
    )
    fake.deliver(box.email, 'not an email at all \u0000\u0000')
    fake.deliver(
      box.email,
      replyEml({
        from: 'ola@lead.test',
        to: box.email,
        subject: 'Re: Freight',
        inReplyTo: first.messageId,
      }),
    )
    const res = await syncMailbox(box.id, new Date(MONDAY_9.getTime() + 40 * 60_000))
    expect(res.handled).toBe(3)
    expect(await stateOf(c.id, 'ola@lead.test')).toMatchObject({ state: 'replied' })
    const [m] = await getDb().select().from(mailbox).where(eq(mailbox.id, box.id))
    expect(m!.imapLastUid).toBeGreaterThan(0)
  })
})
