/**
 * The real SMTP and IMAP adapter against GreenMail, a test mail server. Runs in CI, where
 * GreenMail is a service container; skipped locally unless GREENMAIL_HOST is set, e.g. with
 * `docker run -p 3025:3025 -p 3143:3143 -e GREENMAIL_OPTS="-Dgreenmail.setup.test.all
 * -Dgreenmail.hostname=0.0.0.0 -Dgreenmail.auth.disabled" greenmail/standalone:2.1.16`.
 */
import { ImapFlow } from 'imapflow'
import { afterAll, describe, expect, it } from 'vitest'
import { and, closeDb, eq, getDb } from '@sendry/db'
import { campaignLead, lead } from '@sendry/db/schema'
import { closeQueues } from '@sendry/queue'
import { signUp } from '../../../../test/helpers'
import { createAuth } from '../auth'
import {
  addLeadsToCampaign,
  createCampaign,
  launchCampaign,
  saveSequence,
  setCampaignMailboxes,
  updateCampaign,
} from '../campaigns'
import { resolveContext } from '../context'
import { importLeads } from '../leads'
import { createMailbox } from '../mailboxes'
import { listUserWorkspaces } from '../workspaces'
import { syncMailbox } from './inbox'
import { schedulerTick, sendMessage } from './send'
import { dsnEml, replyEml } from '../../../../test/eml'
import { smtpImapProvider, type ServerConfig } from './provider'

const host = process.env.GREENMAIL_HOST
const run = host ? describe : describe.skip

const account = (user: string) => ({
  smtp: {
    host: host!,
    port: 3025,
    secure: false,
    user,
    password: 'pw',
    allowInvalidCertificate: true,
  } satisfies ServerConfig,
  imap: {
    host: host!,
    port: 3143,
    secure: false,
    user,
    password: 'pw',
    allowInvalidCertificate: true,
  } satisfies ServerConfig,
})

async function append(c: ServerConfig, folder: string, raw: string) {
  const client = new ImapFlow({
    host: c.host,
    port: c.port,
    secure: false,
    auth: { user: c.user, pass: c.password },
    logger: false,
    tls: { rejectUnauthorized: false },
  })
  await client.connect()
  try {
    if (folder !== 'INBOX') await client.mailboxCreate(folder).catch(() => undefined)
    await client.append(folder, raw)
  } finally {
    await client.logout()
  }
}

run('SMTP and IMAP adapter (GreenMail)', () => {
  it('sends over SMTP and reads the inbox in UID order with a resumable cursor', async () => {
    const sender = account(`maya.${Date.now()}@outbound.test`)
    const lead = account(`dana.${Date.now()}@lead.test`)
    await smtpImapProvider.verifySmtp(sender.smtp)
    await smtpImapProvider.verifyImap(lead.imap)

    for (let i = 1; i <= 5; i++) {
      await smtpImapProvider.send(sender.smtp, {
        from: { name: 'Maya', email: sender.smtp.user },
        to: lead.smtp.user,
        subject: `Email ${i}`,
        text: `Body ${i}`,
        messageId: `<m${i}.${Date.now()}@outbound.test>`,
      })
    }

    // First sync takes at most 2, the cursor resumes after them, and nothing repeats.
    const first = await smtpImapProvider.fetchInbox(
      lead.imap,
      { uidValidity: null, lastUid: null },
      2,
    )
    expect(first.messages).toHaveLength(2)
    const second = await smtpImapProvider.fetchInbox(lead.imap, first, 10)
    expect(second.messages).toHaveLength(3)
    const subjects = [...first.messages, ...second.messages].map((m) =>
      m.source
        .toString('utf8')
        .match(/^Subject: (.*)$/m)?.[1]
        ?.trim(),
    )
    expect(subjects).toEqual(['Email 1', 'Email 2', 'Email 3', 'Email 4', 'Email 5'])
    const again = await smtpImapProvider.fetchInbox(lead.imap, second, 10)
    expect(again.messages).toHaveLength(0)
    expect(again.lastUid).toBe(second.lastUid)
  })

  it('picks up a reply and a bounce delivered to the sender', async () => {
    const sender = account(`jonah.${Date.now()}@outbound.test`)
    await smtpImapProvider.verifyImap(sender.imap)
    const start = await smtpImapProvider.fetchInbox(sender.imap, {
      uidValidity: null,
      lastUid: null,
    })
    await append(
      sender.imap,
      'INBOX',
      replyEml({
        from: 'priya@lead.test',
        to: sender.imap.user,
        subject: 'Re: Freight',
        inReplyTo: '<a@outbound.test>',
      }),
    )
    await append(
      sender.imap,
      'INBOX',
      dsnEml({ to: sender.imap.user, failed: 'gone@lead.test', originalId: '<b@outbound.test>' }),
    )
    const next = await smtpImapProvider.fetchInbox(sender.imap, start)
    expect(next.messages).toHaveLength(2)
    expect(next.messages[1]!.source.toString('utf8')).toContain('multipart/report')
  })

  it('finds a sent email by Message-ID in the Sent folder', async () => {
    const sender = account(`lena.${Date.now()}@outbound.test`)
    await smtpImapProvider.verifyImap(sender.imap)
    const id = `<sent.${Date.now()}@outbound.test>`
    expect(await smtpImapProvider.findSent(sender.imap, id)).toBe(false)
    await append(
      sender.imap,
      'Sent',
      replyEml({ from: sender.imap.user, to: 'dana@lead.test', subject: 'Freight', id }),
    )
    expect(await smtpImapProvider.findSent(sender.imap, id)).toBe(true)
    expect(await smtpImapProvider.findSent(sender.imap, '<other@outbound.test>')).toBe(false)
  })

  it('runs the engine end to end: send, reply over SMTP, sync, sequence stops', async () => {
    const stamp = Date.now()
    const senderEmail = `ops.${stamp}@outbound.test`
    const leadEmail = `ines.${stamp}@lead.test`
    const sender = account(senderEmail)
    const prospect = account(leadEmail)
    const u = await signUp(createAuth(), 'GreenMail Owner')
    const [ws] = await listUserWorkspaces(u.userId)
    const ctx = await resolveContext(u.userId, ws!.id)
    const box = await createMailbox(
      ctx,
      {
        email: senderEmail,
        fromName: 'Ops',
        smtp: sender.smtp,
        imap: sender.imap,
        dailyLimit: 50,
        minGapSeconds: 10,
        maxGapSeconds: 10,
        timezone: 'UTC',
        signature: '',
      },
      { verify: false },
    )
    const c = await createCampaign(ctx, 'GreenMail', { timezone: 'UTC' })
    await updateCampaign(ctx, c.id, {
      sendDays: [0, 1, 2, 3, 4, 5, 6],
      windowStartMinute: 0,
      windowEndMinute: 1440,
    })
    await saveSequence(ctx, c.id, [
      { waitDays: 0, subject: 'Freight', body: 'One' },
      { waitDays: 0, subject: '', body: 'Two' },
    ])
    await setCampaignMailboxes(ctx, c.id, [box.id])
    const imported = await importLeads(ctx, {
      fileName: 'x.csv',
      mapping: { Email: 'email' },
      listName: 'L',
      rows: [{ Email: leadEmail }],
    })
    await addLeadsToCampaign(ctx, c.id, { listId: imported.listId! })
    const now = new Date()
    await launchCampaign(ctx, c.id, now)
    await syncMailbox(box.id, now)
    const { queued } = await schedulerTick(now)
    expect(await sendMessage(queued[0]!, now)).toBe('sent')

    // The prospect finds it in their real inbox and replies to it over SMTP.
    const inbox = await smtpImapProvider.fetchInbox(prospect.imap, {
      uidValidity: null,
      lastUid: null,
    })
    const first = inbox.messages
      .map((m) => m.source.toString('utf8'))
      .find((m) => m.includes('Freight'))!
    const messageId = first.match(/^Message-ID: (<[^>]+>)/im)![1]!
    await smtpImapProvider.send(prospect.smtp, {
      from: { name: 'Ines', email: leadEmail },
      to: senderEmail,
      subject: 'Re: Freight',
      text: 'Interested, call me.',
      messageId: `<reply.${stamp}@lead.test>`,
      inReplyTo: messageId,
      references: messageId,
    })

    // Sync reads the reply from the sender's real inbox; step 2 never goes out.
    const later = new Date(now.getTime() + 60_000)
    const res = await syncMailbox(box.id, later)
    expect(res).toMatchObject({ reply: 1 })
    const [row] = await getDb()
      .select({ state: campaignLead.state })
      .from(campaignLead)
      .innerJoin(lead, eq(lead.id, campaignLead.leadId))
      .where(and(eq(campaignLead.campaignId, c.id), eq(lead.email, leadEmail)))
    expect(row!.state).toBe('replied')
    expect((await schedulerTick(new Date(later.getTime() + 60_000))).queued).toEqual([])
  })
})

afterAll(async () => {
  await closeQueues()
  await closeDb()
})
