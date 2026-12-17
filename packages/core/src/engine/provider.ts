/**
 * The boundary between the send engine and real mail servers. Everything that talks SMTP or IMAP
 * goes through `MailProvider`, so tests can swap in a fake and the engine stays deterministic.
 */
import { ImapFlow } from 'imapflow'
import nodemailer from 'nodemailer'

export type ServerConfig = {
  host: string
  port: number
  /** Implicit TLS (465 / 993). When false, STARTTLS is used if the server offers it. */
  secure: boolean
  user: string
  password: string
}

export type OutgoingEmail = {
  from: { name: string; email: string }
  to: string
  subject: string
  text: string
  messageId: string
  inReplyTo?: string | null
  references?: string | null
  headers?: Record<string, string>
}

export type InboxCursor = { uidValidity: number | null; lastUid: number | null }

export type InboxFetch = {
  uidValidity: number
  lastUid: number
  /** Raw RFC 822 sources of messages newer than the cursor, oldest first. */
  messages: { uid: number; source: Buffer }[]
}

/**
 * SMTP failure classes the engine acts on.
 * - `permanent`: the recipient was refused (5xx at RCPT TO). A hard bounce.
 * - `rejected`: the server refused the mailbox or the message (5xx at MAIL FROM or DATA, such as
 *   a sending quota or a content block). The lead is fine; the mailbox needs attention.
 * - `auth`: sign-in failed.
 * - `transient`: refused for now (4xx) or failed before the message was handed over.
 * - `unknown`: the connection broke with no reply after the message may have been handed over.
 *   It may have been delivered, so it must never be retried blindly.
 */
export type SendErrorKind = 'transient' | 'permanent' | 'rejected' | 'auth' | 'unknown'

export class SendError extends Error {
  constructor(
    message: string,
    readonly kind: SendErrorKind,
    readonly code?: number,
  ) {
    super(message)
    this.name = 'SendError'
  }
}

export type SendResult = {
  /** Message-ID the server assigned, when it replaced ours (Microsoft 365, Amazon SES). */
  serverMessageId?: string
}

export interface MailProvider {
  verifySmtp(config: ServerConfig): Promise<void>
  verifyImap(config: ServerConfig): Promise<void>
  send(config: ServerConfig, email: OutgoingEmail): Promise<SendResult>
  fetchInbox(config: ServerConfig, cursor: InboxCursor, maxMessages?: number): Promise<InboxFetch>
  /** Whether a message with this Message-ID is in the Sent folder (reconciler). */
  findSent(config: ServerConfig, messageId: string): Promise<boolean>
}

const TIMEOUT_MS = 20_000

function transport(c: ServerConfig) {
  return nodemailer.createTransport({
    host: c.host,
    port: c.port,
    secure: c.secure,
    auth: { user: c.user, pass: c.password },
    connectionTimeout: TIMEOUT_MS,
    greetingTimeout: TIMEOUT_MS,
    socketTimeout: TIMEOUT_MS * 2,
    // Self-hosters often run mail on private hosts; certificate problems surface as errors.
    tls: { minVersion: 'TLSv1.2' },
  })
}

/** Errors that happen before the message could have been handed to the server. */
const PRE_SEND_CODES = new Set(['EDNS', 'ETLS', 'EENVELOPE', 'EMESSAGE', 'EREQUIRETLS'])
const PRE_SEND_ERRNOS = new Set([
  'ECONNREFUSED',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EHOSTUNREACH',
  'ENETUNREACH',
])

export function classifySmtpError(err: unknown): SendError {
  const e = err as {
    responseCode?: number
    code?: string
    command?: string
    errno?: string | number
    message?: string
  }
  const code = e.responseCode
  const message = e.message ?? String(err)
  if (e.code === 'EAUTH' || code === 535 || code === 534 || code === 530)
    return new SendError(message, 'auth', code)
  if (code && code >= 400 && code < 500) return new SendError(message, 'transient', code)
  if (code && code >= 500) {
    if (e.command === 'RCPT TO') return new SendError(message, 'permanent', code)
    return new SendError(message, 'rejected', code)
  }
  // No reply from the server.
  if (e.command === 'API' || (e.code && PRE_SEND_CODES.has(e.code)))
    return new SendError(message, 'transient')
  const errno = String(e.errno ?? '')
  if (PRE_SEND_ERRNOS.has(errno) || [...PRE_SEND_ERRNOS].some((x) => message.includes(x)))
    return new SendError(message, 'transient')
  return new SendError(message, 'unknown')
}

function imapClient(c: ServerConfig) {
  return new ImapFlow({
    host: c.host,
    port: c.port,
    secure: c.secure,
    auth: { user: c.user, pass: c.password },
    logger: false,
    connectionTimeout: TIMEOUT_MS,
    greetingTimeout: TIMEOUT_MS,
    socketTimeout: TIMEOUT_MS * 3,
  })
}

async function withImap<T>(c: ServerConfig, fn: (client: ImapFlow) => Promise<T>): Promise<T> {
  const client = imapClient(c)
  // An unhandled 'error' event would crash the process.
  client.on('error', () => {})
  await client.connect()
  try {
    return await fn(client)
  } finally {
    await client.logout().catch(() => client.close())
  }
}

export const smtpImapProvider: MailProvider = {
  async verifySmtp(c) {
    try {
      await transport(c).verify()
    } catch (err) {
      throw classifySmtpError(err)
    }
  },

  async verifyImap(c) {
    await withImap(c, async (client) => {
      await client.mailboxOpen('INBOX', { readOnly: true })
    })
  },

  async send(c, email) {
    try {
      const info = await transport(c).sendMail({
        from: { name: email.from.name, address: email.from.email },
        to: email.to,
        subject: email.subject,
        text: email.text,
        messageId: email.messageId,
        inReplyTo: email.inReplyTo ?? undefined,
        references: email.references ?? undefined,
        headers: email.headers,
      })
      if (info.rejected.length > 0) {
        throw new SendError(`Recipient rejected: ${info.response}`, 'permanent', 550)
      }
      const serverMessageId = (info as { serverMessageId?: string }).serverMessageId
      return serverMessageId ? { serverMessageId } : {}
    } catch (err) {
      throw err instanceof SendError ? err : classifySmtpError(err)
    }
  },

  async fetchInbox(c, cursor, maxMessages = 200) {
    return withImap(c, async (client) => {
      const box = await client.mailboxOpen('INBOX', { readOnly: true })
      const uidValidity = Number(box.uidValidity)
      // A changed UIDVALIDITY invalidates every stored UID: start from the current end.
      const reset = cursor.uidValidity !== uidValidity || cursor.lastUid === null
      const from = reset ? Math.max(1, Number(box.uidNext ?? 1) - 50) : cursor.lastUid! + 1
      const messages: InboxFetch['messages'] = []
      let lastUid = reset ? from - 1 : cursor.lastUid!
      if (box.exists > 0) {
        for await (const msg of client.fetch(
          `${from}:*`,
          { uid: true, source: true },
          { uid: true },
        )) {
          // `n:*` always returns the last message even when its UID is below n.
          if (msg.uid < from || !msg.source) continue
          messages.push({ uid: msg.uid, source: msg.source })
          lastUid = Math.max(lastUid, msg.uid)
          if (messages.length >= maxMessages) break
        }
      }
      return { uidValidity, lastUid, messages }
    })
  },

  async findSent(c, messageId) {
    return withImap(c, async (client) => {
      const boxes = await client.list()
      const sent =
        boxes.find((b) => b.specialUse === '\\Sent') ?? boxes.find((b) => /sent/i.test(b.path))
      if (!sent) return false
      await client.mailboxOpen(sent.path, { readOnly: true })
      const found = await client.search({ header: { 'message-id': messageId } }, { uid: true })
      return Array.isArray(found) && found.length > 0
    })
  },
}

let current: MailProvider = smtpImapProvider

export function mailProvider(): MailProvider {
  return current
}

/** Tests only: swap the provider. Returns a function that restores the previous one. */
export function setMailProvider(provider: MailProvider) {
  const previous = current
  current = provider
  return () => {
    current = previous
  }
}
