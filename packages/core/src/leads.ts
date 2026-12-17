import { z } from 'zod'
import { and, asc, count, desc, eq, getDb, ilike, inArray, lt, or, sql, type SQL } from '@sendry/db'
import {
  blocklistEntry,
  lead,
  leadImport,
  leadList,
  leadListMember,
  type ImportRowError,
  type LeadStatus,
} from '@sendry/db/schema'
import { recordAudit } from './audit'
import { requireRole, type Ctx } from './context'
import { notFound, SendryError } from './errors'

// ---------------------------------------------------------------------------------------------
// Fields and CSV mapping

export const LEAD_FIELDS = [
  'email',
  'firstName',
  'lastName',
  'company',
  'title',
  'website',
  'phone',
  'timezone',
] as const
export type LeadField = (typeof LEAD_FIELDS)[number]

export const LEAD_FIELD_LABELS: Record<LeadField, string> = {
  email: 'Email',
  firstName: 'First name',
  lastName: 'Last name',
  company: 'Company',
  title: 'Job title',
  website: 'Website',
  phone: 'Phone',
  timezone: 'Timezone',
}

/**
 * Header synonyms, normalized (lowercase, letters and digits only). Covers common exports from
 * Instantly, Smartlead, lemlist, Apollo and spreadsheets.
 */
const SYNONYMS: Record<LeadField, string[]> = {
  email: ['email', 'emailaddress', 'workemail', 'businessemail', 'mail', 'leademail'],
  firstName: ['firstname', 'first', 'givenname', 'fname'],
  lastName: ['lastname', 'last', 'surname', 'familyname', 'lname'],
  company: ['company', 'companyname', 'organization', 'organisation', 'account', 'accountname'],
  title: ['title', 'jobtitle', 'position', 'role', 'designation'],
  website: ['website', 'companywebsite', 'url', 'domain', 'companydomain', 'web'],
  phone: ['phone', 'phonenumber', 'mobile', 'mobilephone', 'telephone', 'workphone'],
  timezone: ['timezone', 'tz', 'time zone'.replace(/\W/g, '')],
}

const normalizeHeader = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, '')

/** Custom field key from a header: "Pain point" becomes "painPoint". */
export function customFieldKey(header: string) {
  const words = header
    .trim()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)
  if (words.length === 0) return ''
  return words
    .map((w, i) =>
      i === 0 ? w.charAt(0).toLowerCase() + w.slice(1) : w.charAt(0).toUpperCase() + w.slice(1),
    )
    .join('')
    .slice(0, 64)
}

/**
 * Suggests a mapping for CSV headers. Values are a lead field, `custom:<key>`, or `skip`.
 * A header like "Full name" is kept as a custom field so nothing is lost.
 */
export function suggestMapping(headers: string[]): Record<string, string> {
  const mapping: Record<string, string> = {}
  const used = new Set<string>()
  for (const h of headers) {
    const n = normalizeHeader(h)
    const field = LEAD_FIELDS.find((f) => !used.has(f) && SYNONYMS[f].includes(n))
    if (field) {
      mapping[h] = field
      used.add(field)
    } else {
      const key = customFieldKey(h)
      mapping[h] = key ? `custom:${key}` : 'skip'
    }
  }
  // No exact email header: take the first header that contains "email".
  if (!used.has('email')) {
    const h = headers.find((x) => normalizeHeader(x).includes('email'))
    if (h) mapping[h] = 'email'
  }
  return mapping
}

const EMAIL = /^[^\s@"<>(),;:]+@[^\s@"<>(),;:]+\.[a-z]{2,}$/i

export function normalizeEmail(raw: string): string | null {
  const v = raw
    .trim()
    .replace(/^mailto:/i, '')
    .replace(/^<|>$/g, '')
    .toLowerCase()
  return EMAIL.test(v) && v.length <= 254 ? v : null
}

export const emailDomain = (email: string) => email.slice(email.lastIndexOf('@') + 1)

// ---------------------------------------------------------------------------------------------
// Import

const MAX_ROWS_PER_CALL = 2000

export const importInput = z.object({
  fileName: z.string().trim().min(1).max(255),
  rows: z.array(z.record(z.string(), z.string())).max(MAX_ROWS_PER_CALL),
  mapping: z.record(z.string(), z.string()),
  /** Add imported leads to this list (created if it doesn't exist). */
  listName: z.string().trim().max(120).optional(),
  /** Overwrite non-empty values of leads that already exist. Default: only fill blanks. */
  overwrite: z.boolean().default(false),
  /** Row number of `rows[0]` in the file, for error messages when importing in chunks. */
  firstRow: z.number().int().min(1).default(2),
  /** Continue an import started by an earlier chunk. */
  importId: z.uuid().optional(),
})
export type ImportInput = z.input<typeof importInput>

type LeadValues = {
  email: string
  firstName?: string
  lastName?: string
  company?: string
  title?: string
  website?: string
  phone?: string
  timezone?: string
  customFields: Record<string, string>
}

function mapRow(row: Record<string, string>, mapping: Record<string, string>) {
  const out: Partial<LeadValues> & { customFields: Record<string, string> } = {
    customFields: {},
  }
  for (const [header, target] of Object.entries(mapping)) {
    const value = row[header]?.trim()
    if (!value || target === 'skip') continue
    if (target.startsWith('custom:')) {
      const key = target.slice(7)
      if (key) out.customFields[key] = value.slice(0, 2000)
    } else if ((LEAD_FIELDS as readonly string[]).includes(target)) {
      ;(out as Record<string, unknown>)[target] = value.slice(0, 500)
    }
  }
  return out
}

/**
 * Imports one chunk of rows. Leads are deduplicated on email (case-insensitive) within the
 * workspace; existing leads get blanks filled (or overwritten with `overwrite`). Blocklisted and
 * invalid addresses are skipped and reported. Large files are sent in chunks that share an
 * `importId`, so the counts add up on one import record.
 */
export async function importLeads(ctx: Ctx, raw: ImportInput) {
  requireRole(ctx, 'member')
  const input = importInput.parse(raw)
  if (!Object.values(input.mapping).includes('email')) {
    throw new SendryError('invalid_input', 'Map one column to Email')
  }
  const db = getDb()

  const errors: ImportRowError[] = []
  const byEmail = new Map<string, LeadValues>()
  input.rows.forEach((row, i) => {
    const mapped = mapRow(row, input.mapping)
    const email = mapped.email ? normalizeEmail(mapped.email) : null
    if (!email) {
      errors.push({
        row: input.firstRow + i,
        message: mapped.email ? `Invalid email "${mapped.email}"` : 'Missing email',
      })
      return
    }
    // Duplicate rows in one file: the later row fills gaps in the earlier one.
    const prev = byEmail.get(email)
    if (prev)
      errors.push({ row: input.firstRow + i, message: `Merged with an earlier row for ${email}` })
    byEmail.set(email, {
      ...mapped,
      ...prev,
      email,
      customFields: { ...mapped.customFields, ...prev?.customFields },
    } as LeadValues)
  })

  const emails = [...byEmail.keys()]
  const blocked = await blockedSet(ctx, emails)
  for (const e of emails) {
    if (blocked.has(e)) {
      byEmail.delete(e)
      errors.push({ row: 0, message: `${e} is on the blocklist` })
    }
  }

  return db.transaction(async (tx) => {
    const list = input.listName
      ? await ensureList(ctx, input.listName, tx as unknown as ReturnType<typeof getDb>)
      : null

    let created = 0
    let updated = 0
    const leadIds: string[] = []
    const values = [...byEmail.values()]
    for (let i = 0; i < values.length; i += 500) {
      const chunk = values.slice(i, i + 500)
      const existing = new Map(
        (
          await tx
            .select()
            .from(lead)
            .where(
              and(
                eq(lead.workspaceId, ctx.workspaceId),
                inArray(
                  lead.email,
                  chunk.map((v) => v.email),
                ),
              ),
            )
        ).map((l) => [l.email, l]),
      )
      const inserts = chunk.filter((v) => !existing.has(v.email))
      if (inserts.length) {
        const rows = await tx
          .insert(lead)
          .values(inserts.map((v) => ({ ...v, workspaceId: ctx.workspaceId })))
          .onConflictDoNothing()
          .returning({ id: lead.id })
        created += rows.length
        leadIds.push(...rows.map((r) => r.id))
      }
      for (const v of chunk) {
        const cur = existing.get(v.email)
        if (!cur) continue
        const patch: Record<string, unknown> = {}
        for (const f of LEAD_FIELDS) {
          if (f === 'email') continue
          const next = v[f]
          if (next && (input.overwrite || !cur[f])) patch[f] = next
        }
        const custom = input.overwrite
          ? { ...cur.customFields, ...v.customFields }
          : { ...v.customFields, ...cur.customFields }
        if (JSON.stringify(custom) !== JSON.stringify(cur.customFields)) patch.customFields = custom
        if (Object.keys(patch).length) {
          await tx.update(lead).set(patch).where(eq(lead.id, cur.id))
          updated++
        }
        leadIds.push(cur.id)
      }
    }

    if (list && leadIds.length) {
      await tx
        .insert(leadListMember)
        .values(
          leadIds.map((leadId) => ({ listId: list.id, leadId, workspaceId: ctx.workspaceId })),
        )
        .onConflictDoNothing()
    }

    const counts = {
      total: input.rows.length,
      created,
      updated,
      skipped: input.rows.length - byEmail.size,
    }
    let importId = input.importId
    if (importId) {
      const [row] = await tx
        .update(leadImport)
        .set({
          total: sql`${leadImport.total} + ${counts.total}`,
          created: sql`${leadImport.created} + ${counts.created}`,
          updated: sql`${leadImport.updated} + ${counts.updated}`,
          skipped: sql`${leadImport.skipped} + ${counts.skipped}`,
          errors: sql`(${leadImport.errors} || ${JSON.stringify(errors.slice(0, 200))}::jsonb)`,
        })
        .where(and(eq(leadImport.id, importId), eq(leadImport.workspaceId, ctx.workspaceId)))
        .returning({ id: leadImport.id })
      if (!row) throw notFound('Import')
    } else {
      const [row] = await tx
        .insert(leadImport)
        .values({
          workspaceId: ctx.workspaceId,
          fileName: input.fileName,
          listId: list?.id,
          createdBy: ctx.actor.type === 'user' ? ctx.actor.id : null,
          mapping: input.mapping,
          ...counts,
          errors: errors.slice(0, 200),
        })
        .returning({ id: leadImport.id })
      importId = row!.id
      await recordAudit(
        ctx,
        'leads.imported',
        { type: 'import', id: importId },
        {
          fileName: input.fileName,
        },
      )
    }
    return { importId, listId: list?.id ?? null, ...counts, errors }
  })
}

// ---------------------------------------------------------------------------------------------
// Leads

export const leadInput = z.object({
  email: z.string().transform((v, c) => {
    const e = normalizeEmail(v)
    if (!e) c.addIssue({ code: 'custom', message: 'Enter a valid email address' })
    return e ?? ''
  }),
  firstName: z.string().trim().max(200).optional(),
  lastName: z.string().trim().max(200).optional(),
  company: z.string().trim().max(200).optional(),
  title: z.string().trim().max(200).optional(),
  website: z.string().trim().max(500).optional(),
  phone: z.string().trim().max(100).optional(),
  timezone: z.string().trim().max(64).optional(),
  customFields: z.record(z.string().max(64), z.string().max(2000)).optional(),
})
export type LeadInput = z.input<typeof leadInput>

const blank = (v: string | undefined) => (v === undefined ? undefined : v || null)

export async function createLead(ctx: Ctx, raw: LeadInput, opts: { listId?: string } = {}) {
  requireRole(ctx, 'member')
  const input = leadInput.parse(raw)
  if ((await blockedSet(ctx, [input.email])).size) {
    throw new SendryError('invalid_input', `${input.email} is on the blocklist`)
  }
  const [row] = await getDb()
    .insert(lead)
    .values({ ...input, customFields: input.customFields ?? {}, workspaceId: ctx.workspaceId })
    .onConflictDoNothing()
    .returning()
  if (!row) throw new SendryError('conflict', `${input.email} is already a lead`)
  if (opts.listId) await addToList(ctx, opts.listId, [row.id])
  return row
}

export async function updateLead(ctx: Ctx, id: string, raw: Partial<LeadInput>) {
  requireRole(ctx, 'member')
  const input = leadInput.partial().parse(raw)
  const patch = {
    ...(input.email ? { email: input.email } : {}),
    firstName: blank(input.firstName),
    lastName: blank(input.lastName),
    company: blank(input.company),
    title: blank(input.title),
    website: blank(input.website),
    phone: blank(input.phone),
    timezone: blank(input.timezone),
    ...(input.customFields ? { customFields: input.customFields } : {}),
  }
  const [row] = await getDb()
    .update(lead)
    .set(Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)))
    .where(and(eq(lead.id, id), eq(lead.workspaceId, ctx.workspaceId)))
    .returning()
    .catch((err: unknown) => {
      if ((err as { code?: string }).code === '23505')
        throw new SendryError('conflict', 'Another lead already has that email')
      throw err
    })
  if (!row) throw notFound('Lead')
  return row
}

export async function getLead(ctx: Ctx, id: string) {
  const [row] = await getDb()
    .select()
    .from(lead)
    .where(and(eq(lead.id, id), eq(lead.workspaceId, ctx.workspaceId)))
  if (!row) throw notFound('Lead')
  return row
}

export async function deleteLeads(ctx: Ctx, ids: string[]) {
  requireRole(ctx, 'member')
  if (ids.length === 0) return 0
  const rows = await getDb()
    .delete(lead)
    .where(and(eq(lead.workspaceId, ctx.workspaceId), inArray(lead.id, ids.slice(0, 1000))))
    .returning({ id: lead.id })
  await recordAudit(ctx, 'leads.deleted', undefined, { count: rows.length })
  return rows.length
}

/** Mark a lead do-not-contact (or back to active). Bounced and unsubscribed are set by the engine. */
export async function setLeadStatus(ctx: Ctx, id: string, status: LeadStatus) {
  requireRole(ctx, 'member')
  const [row] = await getDb()
    .update(lead)
    .set({ status })
    .where(and(eq(lead.id, id), eq(lead.workspaceId, ctx.workspaceId)))
    .returning({ id: lead.id })
  if (!row) throw notFound('Lead')
}

export const leadQuery = z.object({
  search: z.string().trim().max(200).optional(),
  listId: z.uuid().optional(),
  status: z.enum(['active', 'bounced', 'unsubscribed', 'do_not_contact']).optional(),
  /** Keyset cursor: `<createdAt ISO>|<id>` of the last row on the previous page. */
  cursor: z.string().optional(),
  limit: z.number().int().min(1).max(200).default(50),
})
export type LeadQuery = z.input<typeof leadQuery>

/** Newest first, with keyset pagination so deep pages stay fast. */
export async function listLeads(ctx: Ctx, raw: LeadQuery = {}) {
  const q = leadQuery.parse(raw)
  const where: SQL[] = [eq(lead.workspaceId, ctx.workspaceId)]
  if (q.search) {
    const s = `%${q.search.replace(/[%_\\]/g, '\\$&')}%`
    where.push(
      or(
        ilike(lead.email, s),
        ilike(lead.firstName, s),
        ilike(lead.lastName, s),
        ilike(lead.company, s),
      )!,
    )
  }
  if (q.status) where.push(eq(lead.status, q.status))
  if (q.listId) {
    where.push(
      inArray(
        lead.id,
        getDb()
          .select({ id: leadListMember.leadId })
          .from(leadListMember)
          .where(
            and(
              eq(leadListMember.listId, q.listId),
              eq(leadListMember.workspaceId, ctx.workspaceId),
            ),
          ),
      ),
    )
  }
  // JS dates carry milliseconds, Postgres microseconds: compare and order at ms precision.
  const createdMs = sql<Date>`date_trunc('milliseconds', ${lead.createdAt})`
  if (q.cursor) {
    const [at, id] = q.cursor.split('|')
    const date = new Date(at ?? '')
    if (id && !Number.isNaN(date.getTime())) {
      where.push(
        sql`(${createdMs}, ${lead.id}) < (${date.toISOString()}::timestamptz, ${id}::uuid)`,
      )
    }
  }
  const rows = await getDb()
    .select()
    .from(lead)
    .where(and(...where))
    .orderBy(desc(createdMs), desc(lead.id))
    .limit(q.limit + 1)
  const page = rows.slice(0, q.limit)
  const last = page.at(-1)
  return {
    leads: page,
    nextCursor: rows.length > q.limit && last ? `${last.createdAt.toISOString()}|${last.id}` : null,
  }
}

export async function countLeads(ctx: Ctx) {
  const [row] = await getDb()
    .select({ n: count() })
    .from(lead)
    .where(eq(lead.workspaceId, ctx.workspaceId))
  return row?.n ?? 0
}

/** Custom field keys in use, for the template variable picker and table columns. */
export async function customFieldKeys(ctx: Ctx): Promise<string[]> {
  const rows = await getDb().execute<{ key: string }>(
    sql`select distinct jsonb_object_keys(${lead.customFields}) as key from ${lead}
        where ${lead.workspaceId} = ${ctx.workspaceId} order by 1 limit 200`,
  )
  return rows.map((r) => r.key)
}

// ---------------------------------------------------------------------------------------------
// Lists

type Db = ReturnType<typeof getDb>

async function ensureList(ctx: Ctx, name: string, db: Db = getDb()) {
  const [existing] = await db
    .select()
    .from(leadList)
    .where(and(eq(leadList.workspaceId, ctx.workspaceId), eq(leadList.name, name)))
  if (existing) return existing
  const [row] = await db
    .insert(leadList)
    .values({ workspaceId: ctx.workspaceId, name })
    .onConflictDoNothing()
    .returning()
  if (row) return row
  const [again] = await db
    .select()
    .from(leadList)
    .where(and(eq(leadList.workspaceId, ctx.workspaceId), eq(leadList.name, name)))
  return again!
}

export async function createList(ctx: Ctx, name: string) {
  requireRole(ctx, 'member')
  const clean = z.string().trim().min(1, 'Name is required').max(120).parse(name)
  return ensureList(ctx, clean)
}

export async function listLists(ctx: Ctx) {
  return getDb()
    .select({
      id: leadList.id,
      name: leadList.name,
      createdAt: leadList.createdAt,
      size: count(leadListMember.leadId),
    })
    .from(leadList)
    .leftJoin(leadListMember, eq(leadListMember.listId, leadList.id))
    .where(eq(leadList.workspaceId, ctx.workspaceId))
    .groupBy(leadList.id)
    .orderBy(asc(leadList.name))
}

async function loadList(ctx: Ctx, id: string) {
  const [row] = await getDb()
    .select()
    .from(leadList)
    .where(and(eq(leadList.id, id), eq(leadList.workspaceId, ctx.workspaceId)))
  if (!row) throw notFound('List')
  return row
}

export async function addToList(ctx: Ctx, listId: string, leadIds: string[]) {
  requireRole(ctx, 'member')
  await loadList(ctx, listId)
  if (leadIds.length === 0) return
  // Only this workspace's leads.
  const owned = await getDb()
    .select({ id: lead.id })
    .from(lead)
    .where(and(eq(lead.workspaceId, ctx.workspaceId), inArray(lead.id, leadIds)))
  if (owned.length === 0) return
  await getDb()
    .insert(leadListMember)
    .values(owned.map((l) => ({ listId, leadId: l.id, workspaceId: ctx.workspaceId })))
    .onConflictDoNothing()
}

export async function deleteList(ctx: Ctx, id: string) {
  requireRole(ctx, 'member')
  await loadList(ctx, id)
  await getDb()
    .delete(leadList)
    .where(and(eq(leadList.id, id), eq(leadList.workspaceId, ctx.workspaceId)))
}

// ---------------------------------------------------------------------------------------------
// Blocklist

/** Which of `emails` are blocked by an exact entry or their domain. */
export async function blockedSet(ctx: Ctx, emails: string[]): Promise<Set<string>> {
  if (emails.length === 0) return new Set()
  const domains = [...new Set(emails.map(emailDomain))]
  const rows = await getDb()
    .select({ value: blocklistEntry.value })
    .from(blocklistEntry)
    .where(
      and(
        eq(blocklistEntry.workspaceId, ctx.workspaceId),
        inArray(blocklistEntry.value, [...emails, ...domains]),
      ),
    )
  const hit = new Set(rows.map((r) => r.value))
  return new Set(emails.filter((e) => hit.has(e) || hit.has(emailDomain(e))))
}

export function parseBlocklistValue(
  raw: string,
): { value: string; kind: 'email' | 'domain' } | null {
  const v = raw.trim().toLowerCase().replace(/^@/, '')
  if (!v) return null
  if (v.includes('@')) {
    const e = normalizeEmail(v)
    return e ? { value: e, kind: 'email' } : null
  }
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(v) ? { value: v, kind: 'domain' } : null
}

/** Adds emails or domains (one per line or comma-separated). Returns how many were new. */
export async function addToBlocklist(ctx: Ctx, input: string, reason?: string) {
  requireRole(ctx, 'member')
  const parts = input.split(/[\s,;]+/).filter(Boolean)
  const parsed = parts.map(parseBlocklistValue)
  const invalid = parts.filter((_, i) => !parsed[i])
  if (invalid.length) {
    throw new SendryError(
      'invalid_input',
      `Not an email or domain: ${invalid.slice(0, 3).join(', ')}`,
    )
  }
  const values = parsed.filter((p): p is NonNullable<typeof p> => !!p)
  if (values.length === 0) return 0
  const rows = await getDb()
    .insert(blocklistEntry)
    .values(values.map((v) => ({ ...v, reason, workspaceId: ctx.workspaceId })))
    .onConflictDoNothing()
    .returning({ id: blocklistEntry.id })
  await recordAudit(ctx, 'blocklist.added', undefined, { count: rows.length })
  return rows.length
}

export async function listBlocklist(ctx: Ctx) {
  return getDb()
    .select()
    .from(blocklistEntry)
    .where(eq(blocklistEntry.workspaceId, ctx.workspaceId))
    .orderBy(desc(blocklistEntry.createdAt))
    .limit(1000)
}

export async function removeFromBlocklist(ctx: Ctx, id: string) {
  requireRole(ctx, 'member')
  await getDb()
    .delete(blocklistEntry)
    .where(and(eq(blocklistEntry.id, id), eq(blocklistEntry.workspaceId, ctx.workspaceId)))
}
