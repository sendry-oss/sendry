import { and, asc, count, eq, getDb, gte, inArray } from '@sendry/db'
import { z } from 'zod'
import { mailbox, message, type MailboxStatus } from '@sendry/db/schema'
import { recordAudit } from './audit'
import { requireRole, type Ctx } from './context'
import { notFound, SendryError } from './errors'
import { mailProvider, type ServerConfig } from './engine/provider'
import { isValidTimeZone, startOfZonedDay } from './engine/time'
import { openSecret, sealSecret } from './secrets'

/** Connection presets for common providers; users still type their own credentials. */
export const MAILBOX_PRESETS = {
  google: {
    label: 'Google Workspace',
    help: 'Use an app password (requires 2-step verification).',
    smtp: { host: 'smtp.gmail.com', port: 465, secure: true },
    imap: { host: 'imap.gmail.com', port: 993, secure: true },
  },
  microsoft: {
    label: 'Microsoft 365',
    help: 'SMTP AUTH must be enabled for the mailbox in the Microsoft 365 admin center.',
    smtp: { host: 'smtp.office365.com', port: 587, secure: false },
    imap: { host: 'outlook.office365.com', port: 993, secure: true },
  },
  zoho: {
    label: 'Zoho Mail',
    help: 'Use an app-specific password if two-factor authentication is on.',
    smtp: { host: 'smtp.zoho.com', port: 465, secure: true },
    imap: { host: 'imap.zoho.com', port: 993, secure: true },
  },
  fastmail: {
    label: 'Fastmail',
    help: 'Create an app password with IMAP and SMTP access.',
    smtp: { host: 'smtp.fastmail.com', port: 465, secure: true },
    imap: { host: 'imap.fastmail.com', port: 993, secure: true },
  },
  custom: {
    label: 'Other (SMTP and IMAP)',
    help: 'Use the settings from your email provider.',
    smtp: { host: '', port: 587, secure: false },
    imap: { host: '', port: 993, secure: true },
  },
} as const

const server = z.object({
  host: z.string().trim().min(1, 'Host is required').max(255),
  port: z.coerce.number().int().min(1).max(65535),
  secure: z.boolean(),
  user: z.string().trim().min(1, 'Username is required').max(320),
  password: z.string().min(1, 'Password is required').max(1024),
})

const limits = {
  fromName: z.string().trim().max(120),
  dailyLimit: z.coerce.number().int().min(1).max(2000),
  minGapSeconds: z.coerce.number().int().min(10).max(86_400),
  maxGapSeconds: z.coerce.number().int().min(10).max(86_400),
  timezone: z.string().refine(isValidTimeZone, 'Unknown timezone'),
  signature: z.string().max(5000),
}

export const mailboxInput = z
  .object({
    email: z.email().transform((v) => v.trim().toLowerCase()),
    smtp: server,
    imap: server,
    ...limits,
  })
  .refine((v) => v.minGapSeconds <= v.maxGapSeconds, {
    message: 'Minimum gap must not exceed the maximum',
    path: ['maxGapSeconds'],
  })
export type MailboxInput = z.input<typeof mailboxInput>

export const mailboxSettingsInput = z
  .object({
    ...limits,
    smtpPassword: z.string().max(1024).optional(),
    imapPassword: z.string().max(1024).optional(),
  })
  .partial()
export type MailboxSettingsInput = z.input<typeof mailboxSettingsInput>

type Credentials = { smtpPassword: string; imapPassword: string }
type MailboxRow = typeof mailbox.$inferSelect

const secretContext = (id: string) => `mailbox:${id}`

/** Fields safe to show in the UI. Credentials never leave the server. */
function toPublic(row: MailboxRow) {
  const { credentials: _credentials, ...rest } = row
  void _credentials
  return rest
}
export type Mailbox = ReturnType<typeof toPublic>

/**
 * MAIL_ALLOW_INVALID_CERTIFICATES=true lets mailboxes connect to servers with self-signed
 * certificates. For self-hosters whose mail server is on a private network, and for tests.
 */
const allowInvalidCertificate = () => process.env.MAIL_ALLOW_INVALID_CERTIFICATES === 'true'

export function mailboxServers(row: MailboxRow): { smtp: ServerConfig; imap: ServerConfig } {
  const c = openSecret<Credentials>(row.credentials, secretContext(row.id))
  const insecure = allowInvalidCertificate()
  return {
    smtp: {
      host: row.smtpHost,
      port: row.smtpPort,
      secure: row.smtpSecure,
      user: row.smtpUser,
      password: c.smtpPassword,
      allowInvalidCertificate: insecure,
    },
    imap: {
      host: row.imapHost,
      port: row.imapPort,
      secure: row.imapSecure,
      user: row.imapUser,
      password: c.imapPassword,
      allowInvalidCertificate: insecure,
    },
  }
}

function friendly(err: unknown, which: 'SMTP' | 'IMAP') {
  const msg = err instanceof Error ? err.message : String(err)
  if (/auth|credentials|535|LOGIN failed|Invalid login/i.test(msg))
    return `${which} sign-in failed. Check the username and password (app password for Google).`
  if (/ENOTFOUND|EAI_AGAIN/.test(msg)) return `${which} host not found.`
  if (/ECONNREFUSED/.test(msg)) return `${which} server refused the connection. Check the port.`
  if (/timeout|ETIMEDOUT/i.test(msg)) return `${which} server did not respond. Check host and port.`
  if (/certificate|TLS|SSL|wrong version/i.test(msg))
    return `${which} TLS failed. Try the other security setting for this port.`
  return `${which} check failed: ${msg}`
}

/** Verifies both connections. Throws a readable `invalid_input` error on failure. */
export async function testMailboxConnection(
  ctx: Ctx,
  input: { smtp: ServerConfig; imap: ServerConfig },
) {
  requireRole(ctx, 'admin')
  const provider = mailProvider()
  const [smtp, imap] = await Promise.allSettled([
    provider.verifySmtp(input.smtp),
    provider.verifyImap(input.imap),
  ])
  const errors = [
    smtp.status === 'rejected' ? friendly(smtp.reason, 'SMTP') : null,
    imap.status === 'rejected' ? friendly(imap.reason, 'IMAP') : null,
  ].filter((e): e is string => !!e)
  if (errors.length) throw new SendryError('invalid_input', errors.join(' '), { errors })
}

export async function createMailbox(ctx: Ctx, raw: MailboxInput, opts: { verify?: boolean } = {}) {
  requireRole(ctx, 'admin')
  const input = mailboxInput.parse(raw)
  if (opts.verify !== false) await testMailboxConnection(ctx, input)

  const db = getDb()
  const [existing] = await db
    .select({ id: mailbox.id })
    .from(mailbox)
    .where(and(eq(mailbox.workspaceId, ctx.workspaceId), eq(mailbox.email, input.email)))
  if (existing) throw new SendryError('conflict', `${input.email} is already connected`)

  const id = crypto.randomUUID()
  const [row] = await db
    .insert(mailbox)
    .values({
      id,
      workspaceId: ctx.workspaceId,
      email: input.email,
      fromName: input.fromName,
      smtpHost: input.smtp.host,
      smtpPort: input.smtp.port,
      smtpSecure: input.smtp.secure,
      smtpUser: input.smtp.user,
      imapHost: input.imap.host,
      imapPort: input.imap.port,
      imapSecure: input.imap.secure,
      imapUser: input.imap.user,
      credentials: sealSecret(
        { smtpPassword: input.smtp.password, imapPassword: input.imap.password },
        secretContext(id),
      ),
      dailyLimit: input.dailyLimit,
      minGapSeconds: input.minGapSeconds,
      maxGapSeconds: input.maxGapSeconds,
      timezone: input.timezone,
      signature: input.signature,
    })
    .returning()
  await recordAudit(ctx, 'mailbox.created', { type: 'mailbox', id }, { email: input.email })
  return toPublic(row!)
}

async function loadRow(ctx: Ctx, id: string) {
  const [row] = await getDb()
    .select()
    .from(mailbox)
    .where(and(eq(mailbox.id, id), eq(mailbox.workspaceId, ctx.workspaceId)))
  if (!row) throw notFound('Mailbox')
  return row
}

export async function getMailbox(ctx: Ctx, id: string) {
  return toPublic(await loadRow(ctx, id))
}

/** Mailboxes with how many emails each has used of today's cap (in its own timezone). */
export async function listMailboxes(ctx: Ctx, now = new Date()) {
  const db = getDb()
  const rows = await db
    .select()
    .from(mailbox)
    .where(eq(mailbox.workspaceId, ctx.workspaceId))
    .orderBy(asc(mailbox.createdAt))
  if (rows.length === 0) return []
  const used = await sentTodayByMailbox(
    rows.map((r) => ({ id: r.id, timezone: r.timezone })),
    now,
  )
  return rows.map((r) => ({ ...toPublic(r), sentToday: used.get(r.id) ?? 0 }))
}

/** Emails queued, sending or sent since local midnight, per mailbox. Counts toward the cap. */
export async function sentTodayByMailbox(
  boxes: { id: string; timezone: string }[],
  now: Date,
): Promise<Map<string, number>> {
  const result = new Map<string, number>()
  // Group by day start so mailboxes in the same timezone share one query.
  const byStart = new Map<number, string[]>()
  for (const b of boxes) {
    const start = startOfZonedDay(now, b.timezone).getTime()
    byStart.set(start, [...(byStart.get(start) ?? []), b.id])
  }
  for (const [start, ids] of byStart) {
    const rows = await getDb()
      .select({ mailboxId: message.mailboxId, n: count() })
      .from(message)
      .where(
        and(
          inArray(message.mailboxId, ids),
          eq(message.direction, 'outbound'),
          inArray(message.status, ['queued', 'sending', 'sent', 'bounced']),
          gte(message.createdAt, new Date(start)),
        ),
      )
      .groupBy(message.mailboxId)
    for (const r of rows) result.set(r.mailboxId, r.n)
  }
  return result
}

export async function updateMailbox(ctx: Ctx, id: string, raw: MailboxSettingsInput) {
  requireRole(ctx, 'admin')
  const input = mailboxSettingsInput.parse(raw)
  const row = await loadRow(ctx, id)
  const min = input.minGapSeconds ?? row.minGapSeconds
  const max = input.maxGapSeconds ?? row.maxGapSeconds
  if (min > max) throw new SendryError('invalid_input', 'Minimum gap must not exceed the maximum')

  const { smtpPassword, imapPassword, ...settings } = input
  let credentials: string | undefined
  if (smtpPassword || imapPassword) {
    const current = openSecret<Credentials>(row.credentials, secretContext(id))
    const next = {
      smtpPassword: smtpPassword || current.smtpPassword,
      imapPassword: imapPassword || current.imapPassword,
    }
    const servers = mailboxServers(row)
    await testMailboxConnection(ctx, {
      smtp: { ...servers.smtp, password: next.smtpPassword },
      imap: { ...servers.imap, password: next.imapPassword },
    })
    credentials = sealSecret(next, secretContext(id))
  }

  const [updated] = await getDb()
    .update(mailbox)
    .set({
      ...settings,
      ...(credentials ? { credentials, status: 'active' as const, statusReason: null } : {}),
    })
    .where(and(eq(mailbox.id, id), eq(mailbox.workspaceId, ctx.workspaceId)))
    .returning()
  await recordAudit(
    ctx,
    'mailbox.updated',
    { type: 'mailbox', id },
    {
      fields: Object.keys(settings),
      credentialsChanged: !!credentials,
    },
  )
  return toPublic(updated!)
}

/** Pause or resume. Pausing stops new sends within one scheduler tick. */
export async function setMailboxStatus(ctx: Ctx, id: string, status: 'active' | 'paused') {
  requireRole(ctx, 'member')
  await loadRow(ctx, id)
  await getDb()
    .update(mailbox)
    .set({ status, statusReason: status === 'paused' ? 'Paused by a teammate' : null })
    .where(and(eq(mailbox.id, id), eq(mailbox.workspaceId, ctx.workspaceId)))
  await recordAudit(ctx, status === 'paused' ? 'mailbox.paused' : 'mailbox.resumed', {
    type: 'mailbox',
    id,
  })
}

export async function deleteMailbox(ctx: Ctx, id: string) {
  requireRole(ctx, 'admin')
  const row = await loadRow(ctx, id)
  await getDb()
    .delete(mailbox)
    .where(and(eq(mailbox.id, id), eq(mailbox.workspaceId, ctx.workspaceId)))
  await recordAudit(ctx, 'mailbox.deleted', { type: 'mailbox', id }, { email: row.email })
}

/** Engine use: mark a mailbox as failing and stop sending from it. */
export async function markMailboxError(id: string, reason: string) {
  await getDb()
    .update(mailbox)
    .set({ status: 'error' satisfies MailboxStatus, statusReason: reason.slice(0, 500) })
    .where(eq(mailbox.id, id))
}
