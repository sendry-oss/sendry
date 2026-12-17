import { SMTPServer } from 'smtp-server'
import type { AddressInfo } from 'node:net'
import type {
  InboxCursor,
  MailProvider,
  OutgoingEmail,
  ServerConfig,
} from '../packages/core/src/engine/provider'
import { SendError } from '../packages/core/src/engine/provider'

/**
 * In-memory mail world for engine tests. Every mailbox (by SMTP user) has a Sent folder and an
 * INBOX; tests inject inbound messages and failures.
 */
export class FakeMail implements MailProvider {
  sent: (OutgoingEmail & { account: string })[] = []
  inboxes = new Map<string, { uid: number; source: Buffer }[]>()
  sentFolder = new Map<string, Set<string>>()
  uidValidity = 1
  /** Next send for these recipients throws this. */
  failures = new Map<string, SendError>()
  badPasswords = new Set<string>()
  /**
   * Called after the provider accepts a message, before send() returns. Return a promise that
   * never settles to simulate the worker process dying mid-send.
   */
  afterAccept?: (email: OutgoingEmail) => void | Promise<void>

  async verifySmtp(c: ServerConfig) {
    if (this.badPasswords.has(c.password)) throw new Error('535 Authentication failed')
  }
  async verifyImap(c: ServerConfig) {
    if (this.badPasswords.has(c.password)) throw new Error('LOGIN failed')
  }
  async send(c: ServerConfig, email: OutgoingEmail) {
    if (this.badPasswords.has(c.password)) throw new SendError('535 auth', 'auth', 535)
    const failure = this.failures.get(email.to)
    if (failure) {
      this.failures.delete(email.to)
      throw failure
    }
    this.sent.push({ ...email, account: c.user })
    const box = this.sentFolder.get(c.user) ?? new Set()
    const serverId = this.rewriteMessageIds ? `<srv.${email.messageId.slice(1, -1)}>` : undefined
    box.add(serverId ?? email.messageId)
    this.sentFolder.set(c.user, box)
    await this.afterAccept?.(email)
    return serverId ? { serverMessageId: serverId } : {}
  }
  /** Behave like Microsoft 365: replace the Message-ID on submission. */
  rewriteMessageIds = false
  async fetchInbox(c: ServerConfig, cursor: InboxCursor) {
    const all = this.inboxes.get(c.user) ?? []
    const last = cursor.uidValidity === this.uidValidity ? (cursor.lastUid ?? 0) : 0
    const messages = all.filter((m) => m.uid > last)
    return {
      uidValidity: this.uidValidity,
      lastUid: Math.max(last, ...all.map((m) => m.uid)),
      messages,
    }
  }
  async findSent(c: ServerConfig, messageId: string) {
    return this.sentFolder.get(c.user)?.has(messageId) ?? false
  }

  /** Deliver a raw message to a mailbox's INBOX. */
  deliver(account: string, raw: string) {
    const box = this.inboxes.get(account) ?? []
    box.push({ uid: (box.at(-1)?.uid ?? 0) + 1, source: Buffer.from(raw.replace(/\n/g, '\r\n')) })
    this.inboxes.set(account, box)
  }
}

/** An SMTP server that greets, then drops the connection when the client says EHLO. */
export async function startDroppingServer() {
  const { createServer } = await import('node:net')
  const server = createServer((sock) => {
    sock.write('220 mx.test ESMTP\r\n')
    sock.on('data', (d) => {
      if (/^EHLO/i.test(d.toString())) sock.destroy()
    })
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const port = (server.address() as { port: number }).port
  return { port, close: () => new Promise<void>((r) => server.close(() => r())) }
}

/**
 * A real SMTP server on a random local port that accepts one username/password. Recipients
 * starting with `reject` are refused as unknown (5.1.1), `policy` by policy (5.7.1). Senders whose
 * address starts with `quota` are refused at MAIL FROM; bodies containing `BLOCKED` are refused
 * at DATA; bodies containing `HANGUP` make the server drop the connection after reading them.
 */
export async function startSmtpServer(user = 'sender@example.test', pass = 'secret') {
  const received: { from: string; to: string[]; raw: string }[] = []
  const server = new SMTPServer({
    secure: false,
    disabledCommands: ['STARTTLS'],
    authOptional: false,
    allowInsecureAuth: true,
    logger: false,
    onAuth(auth, _session, cb) {
      if (auth.username === user && auth.password === pass) cb(null, { user })
      else cb(new Error('Invalid username or password'))
    },
    onMailFrom(address, _session, cb) {
      if (address.address.startsWith('quota')) {
        const err = new Error('Daily sending quota exceeded') as Error & { responseCode: number }
        err.responseCode = 550
        cb(err)
      } else cb()
    },
    onRcptTo(address, _session, cb) {
      const refuse = (text: string) => {
        const err = new Error(text) as Error & { responseCode: number }
        err.responseCode = 550
        cb(err)
      }
      if (address.address.startsWith('reject')) refuse('5.1.1 No such user')
      else if (address.address.startsWith('policy')) refuse('5.7.1 Sender blocked by policy')
      else cb()
    },
    onData(stream, session, cb) {
      const chunks: Buffer[] = []
      stream.on('data', (c: Buffer) => chunks.push(c))
      stream.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8')
        if (raw.includes('HANGUP')) {
          // Drop every connection without answering, after the body was read.
          const conns = (
            server as unknown as { connections: Set<{ _socket: { destroy(): void } }> }
          ).connections
          for (const c of conns) c._socket.destroy()
          return
        }
        if (raw.includes('BLOCKED')) {
          const err = new Error('Message rejected as spam') as Error & { responseCode: number }
          err.responseCode = 554
          return cb(err)
        }
        received.push({
          from: session.envelope.mailFrom ? session.envelope.mailFrom.address : '',
          to: session.envelope.rcptTo.map((r) => r.address),
          raw: Buffer.concat(chunks).toString('utf8'),
        })
        cb()
      })
    },
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = (server.server.address() as AddressInfo).port
  return {
    port,
    received,
    config: { host: '127.0.0.1', port, secure: false, user, password: pass } as ServerConfig,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  }
}
