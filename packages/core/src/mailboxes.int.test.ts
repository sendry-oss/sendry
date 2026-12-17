import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { closeDb, eq, getDb } from '@sendry/db'
import { mailbox } from '@sendry/db/schema'
import { closeQueues } from '@sendry/queue'
import { signUp } from '../../../test/helpers'
import { FakeMail, startDroppingServer, startSmtpServer } from '../../../test/mail'
import { createAuth, type Auth } from './auth'
import { resolveContext } from './context'
import { setMailProvider, smtpImapProvider, SendError } from './engine/provider'
import {
  createMailbox,
  getMailbox,
  listMailboxes,
  mailboxServers,
  setMailboxStatus,
  updateMailbox,
  type MailboxInput,
} from './mailboxes'
import { listUserWorkspaces } from './workspaces'

let auth: Auth
const fake = new FakeMail()
let restore: () => void

beforeAll(() => {
  auth = createAuth()
  restore = setMailProvider(fake)
})
afterAll(async () => {
  restore()
  await closeQueues()
  await closeDb()
})

async function ownerCtx(name: string) {
  const u = await signUp(auth, name)
  const [ws] = await listUserWorkspaces(u.userId)
  return resolveContext(u.userId, ws!.id)
}

export function mailboxFixture(email: string, password = 'pw'): MailboxInput {
  const server = { host: 'mail.example.test', port: 465, secure: true, user: email, password }
  return {
    email,
    fromName: 'Maya Reyes',
    smtp: server,
    imap: { ...server, port: 993 },
    dailyLimit: 40,
    minGapSeconds: 60,
    maxGapSeconds: 120,
    timezone: 'Europe/Berlin',
    signature: '',
  }
}

describe('mailboxes', () => {
  it('connects after a live check, encrypts credentials and never returns them', async () => {
    const ctx = await ownerCtx('Mia')
    const box = await createMailbox(ctx, mailboxFixture('Maya@Example.test', 'app-password-1'))
    expect(box.email).toBe('maya@example.test')
    expect(box).not.toHaveProperty('credentials')
    expect(JSON.stringify(await listMailboxes(ctx))).not.toContain('app-password-1')

    const [row] = await getDb().select().from(mailbox).where(eq(mailbox.id, box.id))
    expect(row!.credentials).not.toContain('app-password-1')
    expect(mailboxServers(row!).smtp.password).toBe('app-password-1')
  })

  it('rejects bad credentials with a readable message and stores nothing', async () => {
    const ctx = await ownerCtx('Noor')
    fake.badPasswords.add('wrong')
    await expect(
      createMailbox(ctx, mailboxFixture('noor@example.test', 'wrong')),
    ).rejects.toMatchObject({
      code: 'invalid_input',
      message: expect.stringContaining('SMTP sign-in failed'),
    })
    expect(await listMailboxes(ctx)).toHaveLength(0)
  })

  it('refuses duplicates, scopes to the workspace, and pauses and resumes', async () => {
    const a = await ownerCtx('Oli')
    const b = await ownerCtx('Pia')
    const box = await createMailbox(a, mailboxFixture('oli@example.test'))
    await expect(createMailbox(a, mailboxFixture('oli@example.test'))).rejects.toMatchObject({
      code: 'conflict',
    })
    // Another workspace can connect the same address and cannot see or touch A's.
    await createMailbox(b, mailboxFixture('oli@example.test'))
    await expect(getMailbox(b, box.id)).rejects.toMatchObject({ code: 'not_found' })
    await expect(setMailboxStatus(b, box.id, 'paused')).rejects.toMatchObject({ code: 'not_found' })

    await setMailboxStatus(a, box.id, 'paused')
    expect((await getMailbox(a, box.id)).status).toBe('paused')
    await setMailboxStatus(a, box.id, 'active')
    expect((await getMailbox(a, box.id)).status).toBe('active')
  })

  it('validates gaps and re-verifies when the password changes', async () => {
    const ctx = await ownerCtx('Quinn')
    const box = await createMailbox(ctx, mailboxFixture('quinn@example.test'))
    await expect(updateMailbox(ctx, box.id, { minGapSeconds: 900 })).rejects.toMatchObject({
      code: 'invalid_input',
    })
    fake.badPasswords.add('still-wrong')
    await expect(updateMailbox(ctx, box.id, { smtpPassword: 'still-wrong' })).rejects.toMatchObject(
      {
        code: 'invalid_input',
      },
    )
    const updated = await updateMailbox(ctx, box.id, { smtpPassword: 'new-pw', dailyLimit: 25 })
    expect(updated.dailyLimit).toBe(25)
    const [row] = await getDb().select().from(mailbox).where(eq(mailbox.id, box.id))
    expect(mailboxServers(row!)).toMatchObject({
      smtp: { password: 'new-pw' },
      imap: { password: 'pw' },
    })
  })
})

describe('SMTP adapter against a real local server', () => {
  it('verifies, sends with threading headers, and classifies failures', async () => {
    const server = await startSmtpServer()
    try {
      await smtpImapProvider.verifySmtp(server.config)
      await expect(
        smtpImapProvider.verifySmtp({ ...server.config, password: 'nope' }),
      ).rejects.toMatchObject({ kind: 'auth' })

      await smtpImapProvider.send(server.config, {
        from: { name: 'Maya Reyes', email: 'sender@example.test' },
        to: 'dana@larkspur.test',
        subject: 'Re: Freight costs',
        text: 'Hi Dana',
        messageId: '<abc@sendry.test>',
        inReplyTo: '<first@sendry.test>',
        references: '<first@sendry.test>',
        headers: { 'List-Unsubscribe': '<https://x.test/u/t>' },
      })
      const raw = server.received[0]!.raw
      expect(raw).toMatch(/^Message-ID: <abc@sendry\.test>/m)
      expect(raw).toMatch(/^In-Reply-To: <first@sendry\.test>/m)
      expect(raw).toMatch(/^List-Unsubscribe: <https:\/\/x\.test\/u\/t>/m)

      const err = await smtpImapProvider
        .send(server.config, {
          from: { name: '', email: 'sender@example.test' },
          to: 'reject@larkspur.test',
          subject: 's',
          text: 't',
          messageId: '<r@sendry.test>',
        })
        .catch((e: unknown) => e)
      expect(err).toBeInstanceOf(SendError)
      expect(err).toMatchObject({ kind: 'permanent' })

      const base = {
        from: { name: '', email: 'sender@example.test' },
        to: 'dana@larkspur.test',
        subject: 's',
        messageId: '<x@sendry.test>',
      }
      // Quota at MAIL FROM and a content block at DATA are mailbox problems, not bounces.
      await expect(
        smtpImapProvider.send(server.config, {
          ...base,
          from: { name: '', email: 'quota@example.test' },
          text: 't',
        }),
      ).rejects.toMatchObject({ kind: 'rejected' })
      await expect(
        smtpImapProvider.send(server.config, { ...base, text: 'BLOCKED' }),
      ).rejects.toMatchObject({ kind: 'rejected' })
      // The server read the message and hung up: it may have been delivered.
      await expect(
        smtpImapProvider.send(server.config, { ...base, text: 'HANGUP' }),
      ).rejects.toMatchObject({ kind: 'unknown' })
      // A policy refusal at RCPT TO says nothing about the address: not a bounce.
      await expect(
        smtpImapProvider.send(server.config, { ...base, to: 'policy@larkspur.test', text: 't' }),
      ).rejects.toMatchObject({ kind: 'rejected' })
      // Dropped before DATA: nothing was handed over, so it is safe to retry.
      const dropping = await startDroppingServer()
      try {
        await expect(
          smtpImapProvider.send({ ...server.config, port: dropping.port }, { ...base, text: 't' }),
        ).rejects.toMatchObject({ kind: 'transient' })
      } finally {
        await dropping.close()
      }
      // Nothing listening: certainly not sent.
      await expect(
        smtpImapProvider.send({ ...server.config, port: 1 }, { ...base, text: 't' }),
      ).rejects.toMatchObject({ kind: 'transient' })
    } finally {
      await server.close()
    }
  })
})
