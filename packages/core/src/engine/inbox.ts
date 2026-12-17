/**
 * Inbox sync: read new mail over IMAP, classify it, match it to the email it answers, and act.
 * A real reply stops the lead's sequence; a hard bounce marks the lead bounced; an unsubscribe
 * request unsubscribes them. See docs/ARCHITECTURE.md, "Inbox sync, replies and bounces".
 */
import { simpleParser, type ParsedMail } from 'mailparser'
import { and, desc, eq, getDb, inArray, isNull, lt, lte, or, sql } from '@sendry/db'
import {
  campaign,
  campaignLead,
  event,
  lead,
  mailbox,
  message,
  thread,
  type InboundKind,
} from '@sendry/db/schema'
import { mailboxServers, markMailboxError } from '../mailboxes'
import { checkBounceRate } from './bounce-guard'
import { mailProvider } from './provider'

type MailboxRow = typeof mailbox.$inferSelect

// ---------------------------------------------------------------------------------------------
// Parsing and classification (pure)

export type Inbound = {
  messageId: string | null
  inReplyTo: string[]
  from: string | null
  to: string[]
  subject: string
  text: string
  date: Date | null
  kind: InboundKind
  /** For bounces: the recipient that failed and the Message-ID of the email that bounced. */
  bounce?: { recipient: string | null; originalMessageId: string | null; hard: boolean }
}

const ID = /<[^<>\s]+>/g
const ids = (v: unknown): string[] => {
  const s = Array.isArray(v) ? v.join(' ') : typeof v === 'string' ? v : ''
  return s.match(ID) ?? []
}
const header = (mail: ParsedMail, name: string) => {
  const v = mail.headers.get(name)
  if (v == null) return ''
  if (typeof v === 'string') return v
  if (typeof v === 'object' && 'value' in v) return String((v as { value: unknown }).value)
  return String(v)
}

const BOUNCE_FROM = /^(mailer-daemon|postmaster|mail-daemon|bounce|bounces|noreply-dmarc)/i
const BOUNCE_SUBJECT =
  /(undeliver|delivery status notification|delivery has failed|failure notice|returned mail|mail delivery (failed|subsystem)|could not be delivered|address not found|message not delivered)/i
// Subjects mail clients put on automatic replies. Body wording is not used: a person writing
// "I'm away next week, call me after" is replying, and treating it as automatic would keep
// the follow-ups going.
const AUTO_SUBJECT =
  /^(out of (the )?office|automatic reply|auto(matic)?[- ]?(reply|response)|autoreply|abwesenheitsnotiz|réponse automatique|respuesta automática)\b/i
const UNSUBSCRIBE_BODY =
  /^\s*(unsubscribe|remove me|stop( emailing)?( me)?|take me off|please remove|not interested,? (please )?remove)\b/i

export function classifyInbound(mail: ParsedMail): Inbound {
  const from = mail.from?.value[0]?.address?.toLowerCase() ?? null
  // Postgres text can't hold NUL bytes, which broken mailers sometimes send.
  const clean = (v: string) => v.replaceAll('\u0000', '')
  const subject = clean(mail.subject ?? '')
  const text = clean(mail.text ?? '').slice(0, 100_000)
  const base = {
    messageId: mail.messageId ?? null,
    inReplyTo: [...ids(mail.inReplyTo), ...ids(mail.references)],
    from,
    to: (Array.isArray(mail.to) ? mail.to : mail.to ? [mail.to] : [])
      .flatMap((a) => a.value)
      .map((a) => a.address?.toLowerCase())
      .filter((a): a is string => !!a),
    subject,
    text,
    date: mail.date ?? null,
  }

  const contentType = header(mail, 'content-type')
  const isReport = /multipart\/report/i.test(contentType) && /delivery-status/i.test(contentType)
  if (isReport || (from && BOUNCE_FROM.test(from)) || BOUNCE_SUBJECT.test(subject)) {
    return { ...base, kind: 'bounce', bounce: parseBounce(mail, text) }
  }

  const autoSubmitted = header(mail, 'auto-submitted').toLowerCase()
  const precedence = header(mail, 'precedence').toLowerCase()
  if (
    (autoSubmitted && autoSubmitted !== 'no') ||
    mail.headers.has('x-autoreply') ||
    mail.headers.has('x-autorespond') ||
    ['auto_reply', 'bulk', 'junk'].includes(precedence) ||
    AUTO_SUBJECT.test(subject.replace(/^(re|aw|fw|fwd):\s*/i, ''))
  ) {
    return { ...base, kind: 'auto_reply' }
  }

  if (UNSUBSCRIBE_BODY.test(firstLines(text))) return { ...base, kind: 'unsubscribe' }
  return { ...base, kind: 'reply' }
}

/** The person's own words: lines before the quoted original. */
function firstLines(text: string) {
  const lines: string[] = []
  for (const line of text.split(/\r?\n/)) {
    if (
      /^\s*>/.test(line) ||
      /^On .+wrote:\s*$/.test(line) ||
      /^-{2,}\s*Original Message/i.test(line)
    )
      break
    if (line.trim()) lines.push(line.trim())
    if (lines.length >= 3) break
  }
  return lines.join(' ')
}

function parseBounce(mail: ParsedMail, text: string) {
  // The DSN parts (message/delivery-status, text/rfc822-headers) arrive as attachments.
  const parts = [
    text,
    ...mail.attachments.map((a) =>
      /delivery-status|rfc822/i.test(a.contentType) ? a.content.toString('utf8') : '',
    ),
  ].join('\n')
  const recipient =
    parts.match(/^(?:Final|Original)-Recipient:\s*rfc822;\s*<?([^\s>]+)>?/im)?.[1]?.toLowerCase() ??
    null
  const originalMessageId = parts.match(/^Message-ID:\s*(<[^<>\s]+>)/im)?.[1] ?? null
  const status = parts.match(/^Status:\s*([245])\.\d+\.\d+/im)?.[1]
  // Without a status code, assume hard: providers' human-readable bounces are almost always final.
  const hard = status ? status === '5' : !/\b(temporar|will retry|delayed)\b/i.test(parts)
  return { recipient, originalMessageId, hard }
}

// ---------------------------------------------------------------------------------------------
// Matching and actions

type Outbound = typeof message.$inferSelect

async function findOriginal(box: MailboxRow, inbound: Inbound): Promise<Outbound | null> {
  const db = getDb()
  const refs = [...inbound.inReplyTo]
  if (inbound.bounce?.originalMessageId) refs.push(inbound.bounce.originalMessageId)
  if (refs.length) {
    const [hit] = await db
      .select()
      .from(message)
      .where(
        and(
          eq(message.mailboxId, box.id),
          eq(message.direction, 'outbound'),
          or(inArray(message.messageIdHeader, refs), inArray(message.serverMessageId, refs)),
        ),
      )
      .orderBy(desc(message.sentAt))
      .limit(1)
    if (hit) return hit
  }
  // Fallback: the latest email this mailbox sent to the sender (or the bounced recipient).
  const address = inbound.kind === 'bounce' ? inbound.bounce?.recipient : inbound.from
  if (!address) return null
  const [hit] = await db
    .select()
    .from(message)
    .where(
      and(
        eq(message.mailboxId, box.id),
        eq(message.direction, 'outbound'),
        eq(message.toEmail, address),
        inArray(message.status, ['sent', 'bounced']),
        // Only an email sent before this one arrived can be what it answers.
        ...(inbound.date ? [lte(message.sentAt, inbound.date)] : []),
      ),
    )
    .orderBy(desc(message.sentAt))
    .limit(1)
  return hit ?? null
}

export type InboundResult = { kind: InboundKind; matched: boolean; duplicate?: boolean }

/** Stores and acts on one inbound email. Idempotent per mailbox and Message-ID. */
export async function handleInbound(
  box: MailboxRow,
  raw: Buffer | string,
  now = new Date(),
): Promise<InboundResult> {
  const parsed = await simpleParser(raw, { skipImageLinks: true, skipHtmlToText: false })
  const inbound = classifyInbound(parsed)
  const db = getDb()
  const messageId = inbound.messageId ?? `<no-id.${crypto.randomUUID()}@sendry.local>`

  const [dupe] = await db
    .select({ id: message.id })
    .from(message)
    .where(
      and(
        eq(message.mailboxId, box.id),
        eq(message.direction, 'inbound'),
        eq(message.messageIdHeader, messageId),
      ),
    )
    .limit(1)
  if (dupe) return { kind: inbound.kind, matched: false, duplicate: true }

  const original = await findOriginal(box, inbound)
  // Mail that answers nothing we sent (newsletters, unrelated threads) is not stored in Phase 1.
  if (!original) return { kind: inbound.kind, matched: false }

  await db.transaction(async (tx) => {
    await tx.insert(message).values({
      workspaceId: box.workspaceId,
      direction: 'inbound',
      status: 'received',
      mailboxId: box.id,
      leadId: original.leadId,
      campaignId: original.campaignId,
      campaignLeadId: original.campaignLeadId,
      threadId: original.threadId,
      messageIdHeader: messageId,
      inReplyTo: inbound.inReplyTo[0] ?? null,
      references: inbound.inReplyTo.join(' ') || null,
      fromEmail: inbound.from ?? '',
      toEmail: box.email,
      subject: inbound.subject.slice(0, 1000),
      bodyText: inbound.text,
      inboundKind: inbound.kind,
      receivedAt: inbound.date ?? now,
      createdAt: now,
      updatedAt: now,
    })
    const ev = {
      workspaceId: box.workspaceId,
      campaignId: original.campaignId,
      leadId: original.leadId,
      mailboxId: box.id,
      messageId: original.id,
      createdAt: now,
    }

    if (inbound.kind === 'bounce') {
      if (!inbound.bounce?.hard) return
      await tx
        .update(message)
        .set({ status: 'bounced', updatedAt: now })
        .where(eq(message.id, original.id))
      if (original.leadId)
        await tx.update(lead).set({ status: 'bounced' }).where(eq(lead.id, original.leadId))
      await stopLead(tx, original, 'bounced', 'Hard bounce', now)
      await tx.insert(event).values({ ...ev, type: 'bounce', data: { kind: 'hard', via: 'dsn' } })
      return
    }

    if (original.threadId) {
      await tx
        .update(thread)
        .set({ unread: true, lastMessageAt: now, updatedAt: now })
        .where(eq(thread.id, original.threadId))
    }

    if (inbound.kind === 'auto_reply') {
      await tx.insert(event).values({ ...ev, type: 'auto_reply' })
      return
    }
    if (inbound.kind === 'unsubscribe') {
      if (original.leadId)
        await tx.update(lead).set({ status: 'unsubscribed' }).where(eq(lead.id, original.leadId))
      await stopLead(tx, original, 'unsubscribed', 'Asked to be removed', now)
      await tx.insert(event).values({ ...ev, type: 'unsubscribe', data: { via: 'reply' } })
      return
    }

    // A real reply.
    await tx.insert(event).values({ ...ev, type: 'reply' })
    const [c] = original.campaignId
      ? await tx.select().from(campaign).where(eq(campaign.id, original.campaignId))
      : []
    if (!c || c.stopOnReply) await stopLead(tx, original, 'replied', 'Replied', now)
  })
  if (inbound.kind === 'bounce' && inbound.bounce?.hard) {
    await checkBounceRate({ mailboxId: original.mailboxId, campaignId: original.campaignId }, now)
  }
  return { kind: inbound.kind, matched: true }
}

type Tx = Parameters<Parameters<ReturnType<typeof getDb>['transaction']>[0]>[0]

/** Ends the lead's sequence and cancels any email of theirs still waiting to go out. */
async function stopLead(
  tx: Tx,
  original: Outbound,
  state: 'replied' | 'bounced' | 'unsubscribed',
  reason: string,
  now: Date,
) {
  if (!original.campaignLeadId) return
  await tx
    .update(campaignLead)
    .set({ state, stoppedReason: reason, nextSendAt: null, updatedAt: now })
    .where(
      and(
        eq(campaignLead.id, original.campaignLeadId),
        inArray(campaignLead.state, ['pending', 'waiting', 'in_progress', 'completed']),
      ),
    )
  await tx
    .update(message)
    .set({ status: 'cancelled', error: reason, idempotencyKey: null, updatedAt: now })
    .where(and(eq(message.campaignLeadId, original.campaignLeadId), eq(message.status, 'queued')))
}

// ---------------------------------------------------------------------------------------------
// Sync

/** Fetches new mail for one mailbox and handles it. Advances the cursor as it goes. */
export async function syncMailbox(mailboxId: string, now = new Date()) {
  const db = getDb()
  const [box] = await db.select().from(mailbox).where(eq(mailbox.id, mailboxId))
  if (!box) return { handled: 0 }
  let fetched
  try {
    fetched = await mailProvider().fetchInbox(mailboxServers(box).imap, {
      uidValidity: box.imapUidValidity,
      lastUid: box.imapLastUid,
    })
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    // Not reading replies means follow-ups could go to people who already answered.
    if (/auth|login|credentials/i.test(msg)) {
      await markMailboxError(box.id, `Reading replies failed: ${msg}`)
    }
    throw err
  }
  const counts: Record<string, number> = {}
  let failed = 0
  for (const m of fetched.messages) {
    // One unreadable email must not block every email after it: skip it and move on.
    try {
      const res = await handleInbound(box, m.source, now)
      if (res.matched) counts[res.kind] = (counts[res.kind] ?? 0) + 1
    } catch (err) {
      failed++
      console.warn(
        `Skipped inbound email uid ${m.uid} in mailbox ${box.id}: ${String(err).slice(0, 200)}`,
      )
    }
    await db
      .update(mailbox)
      .set({ imapUidValidity: fetched.uidValidity, imapLastUid: m.uid })
      .where(eq(mailbox.id, box.id))
  }
  await db
    .update(mailbox)
    .set({
      imapUidValidity: fetched.uidValidity,
      imapLastUid: fetched.lastUid,
      lastSyncedAt: now,
    })
    .where(eq(mailbox.id, box.id))
  return { handled: fetched.messages.length, failed, ...counts }
}

/** Mailboxes due for a sync: sending or paused (replies still matter), not synced recently. */
export async function mailboxesDueForSync(now = new Date(), everyMs = 90_000) {
  const rows = await getDb()
    .select({ id: mailbox.id })
    .from(mailbox)
    .where(
      and(
        inArray(mailbox.status, ['active', 'paused']),
        or(
          isNull(mailbox.lastSyncedAt),
          lt(mailbox.lastSyncedAt, new Date(now.getTime() - everyMs)),
        ),
      ),
    )
    .orderBy(sql`${mailbox.lastSyncedAt} nulls first`)
    .limit(500)
  return rows.map((r) => r.id)
}
