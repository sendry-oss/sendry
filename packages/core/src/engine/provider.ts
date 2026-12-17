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
  /** Accept a self-signed or otherwise unverifiable certificate. For test and private servers. */
  allowInvalidCertificate?: boolean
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

type NodemailerLogger = Record<
  'level' | 'trace' | 'debug' | 'info' | 'warn' | 'error' | 'fatal',
  (...args: unknown[]) => void
>

/**
 * `stage.dataStarted` turns true when the server answers DATA with 354, the point after which
 * the message may have been delivered even if the connection breaks before the final reply.
 */
function transport(c: ServerConfig, stage?: { dataStarted: boolean }) {
  const noop = () => undefined
  const watch = (entry: unknown, msg: unknown) => {
    if (stage && (entry as { tnx?: string })?.tnx === 'server' && /^354/.test(String(msg))) {
      stage.dataStarted = true
    }
  }
  const logger: NodemailerLogger = {
    level: noop,
    trace: watch,
    debug: watch,
    info: watch,
    warn: noop,
    error: noop,
    fatal: noop,
  }
  return nodemailer.createTransport({
    host: c.host,
    port: c.port,
    secure: c.secure,
    auth: { user: c.user, pass: c.password },
    connectionTimeout: TIMEOUT_MS,
    greetingTimeout: TIMEOUT_MS,
    socketTimeout: TIMEOUT_MS * 2,
    tls: { minVersion: 'TLSv1.2', rejectUnauthorized: !c.allowInvalidCertificate },
    ...(stage ? { logger: logger as never, debug: true } : {}),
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

/**
 * Enhanced status codes (RFC 3463) that mean the address itself is bad. Others at RCPT TO, like
 * 5.7.x policy or 5.2.x mailbox-full refusals, say nothing reliable about the address.
 */
const BAD_ADDRESS = /\b5\.1\.(1|2|3|6|10)\b/

/**
 * Classifies an SMTP failure. `dataStarted` says whether the server had accepted DATA (354):
 * only then can a failure without a reply mean the message was delivered anyway.
 */
export function classifySmtpError(err: unknown, dataStarted = false): SendError {
  const e = err as {
    responseCode?: number
    code?: string
    command?: string
    response?: string
    message?: string
  }
  const code = e.responseCode
  const message = e.message ?? String(err)
  if (e.code === 'EAUTH' || code === 535 || code === 534 || code === 530)
    return new SendError(message, 'auth', code)
  if (code && code >= 400 && code < 500) return new SendError(message, 'transient', code)
  if (code && code >= 500) {
    const reply = `${e.response ?? ''} ${message}`
    // A recipient refusal is a bounce when it names a bad address, or gives no detail at all.
    if (e.command === 'RCPT TO' && (BAD_ADDRESS.test(reply) || !/\b5\.\d+\.\d+\b/.test(reply)))
      return new SendError(message, 'permanent', code)
    return new SendError(message, 'rejected', code)
  }
  // No reply. Before DATA nothing was handed over: safe to retry. After it, maybe delivered.
  return new SendError(message, dataStarted ? 'unknown' : 'transient')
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
    tls: { rejectUnauthorized: !c.allowInvalidCertificate },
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
    const stage = { dataStarted: false }
    try {
      const info = await transport(c, stage).sendMail({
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
      throw err instanceof SendError ? err : classifySmtpError(err, stage.dataStarted)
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
