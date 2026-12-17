/**
 * The real SMTP and IMAP adapter against GreenMail, a test mail server. Runs in CI, where
 * GreenMail is a service container; skipped locally unless GREENMAIL_HOST is set, e.g. with
 * `docker run -p 3025:3025 -p 3143:3143 -e GREENMAIL_OPTS="-Dgreenmail.setup.test.all
 * -Dgreenmail.hostname=0.0.0.0 -Dgreenmail.auth.disabled" greenmail/standalone:2.1.16`.
 */
import { ImapFlow } from 'imapflow'
import { describe, expect, it } from 'vitest'
import { dsnEml, replyEml } from '../../../../test/eml'
import { smtpImapProvider, type ServerConfig } from './provider'

const host = process.env.GREENMAIL_HOST
const run = host ? describe : describe.skip

const account = (user: string) => ({
  smtp: { host: host!, port: 3025, secure: false, user, password: 'pw' } satisfies ServerConfig,
  imap: { host: host!, port: 3143, secure: false, user, password: 'pw' } satisfies ServerConfig,
})

async function append(c: ServerConfig, folder: string, raw: string) {
  const client = new ImapFlow({
    host: c.host,
    port: c.port,
    secure: false,
    auth: { user: c.user, pass: c.password },
    logger: false,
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
})
