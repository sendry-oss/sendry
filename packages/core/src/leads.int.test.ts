import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { closeDb } from '@sendry/db'
import { closeQueues } from '@sendry/queue'
import { signUp } from '../../../test/helpers'
import { createAuth, type Auth } from './auth'
import { resolveContext } from './context'
import {
  addToBlocklist,
  createLead,
  getLead,
  importLeads,
  listLeads,
  listLists,
  suggestMapping,
} from './leads'
import { listUserWorkspaces } from './workspaces'

let auth: Auth
beforeAll(() => {
  auth = createAuth()
})
afterAll(async () => {
  await closeQueues()
  await closeDb()
})

async function ownerCtx(name: string) {
  const u = await signUp(auth, name)
  const [ws] = await listUserWorkspaces(u.userId)
  return resolveContext(u.userId, ws!.id)
}

const headers = ['Email', 'First Name', 'Company Name', 'Pain point']
const row = (email: string, first = '', company = '', pain = '') => ({
  Email: email,
  'First Name': first,
  'Company Name': company,
  'Pain point': pain,
})

describe('CSV import', () => {
  it('dedupes, fills blanks, skips invalid and blocked rows, and adds to a list', async () => {
    const ctx = await ownerCtx('Rae')
    await addToBlocklist(ctx, 'competitor.com\nceo@rival.io')
    const mapping = suggestMapping(headers)

    const first = await importLeads(ctx, {
      fileName: 'q1.csv',
      mapping,
      listName: 'Logistics Q1',
      rows: [
        row('Dana@Larkspur.co', 'Dana', '', 'Freight costs'),
        row('dana@larkspur.co', '', 'Larkspur'), // same lead, fills company
        row('priya@coldfront.io', 'Priya', 'Coldfront'),
        row('bad-address'),
        row(''),
        row('sam@competitor.com', 'Sam'),
        row('ceo@rival.io'),
      ],
    })
    expect(first).toMatchObject({ total: 7, created: 2, updated: 0, skipped: 5 })
    expect(first.errors.map((e) => e.message)).toEqual([
      'Merged with an earlier row for dana@larkspur.co',
      'Invalid email "bad-address"',
      'Missing email',
      'sam@competitor.com is on the blocklist',
      'ceo@rival.io is on the blocklist',
    ])

    const { leads } = await listLeads(ctx, { search: 'larkspur' })
    expect(leads).toHaveLength(1)
    expect(leads[0]).toMatchObject({
      email: 'dana@larkspur.co',
      firstName: 'Dana',
      company: 'Larkspur',
      customFields: { painPoint: 'Freight costs' },
    })

    // Re-import: blanks get filled, existing values stay unless overwrite.
    const second = await importLeads(ctx, {
      fileName: 'q1-more.csv',
      mapping,
      importId: first.importId,
      rows: [
        row('dana@larkspur.co', 'Danielle', 'Larkspur Freight', 'Ops'),
        row('new@x.io', 'New'),
      ],
    })
    expect(second).toMatchObject({ created: 1, updated: 0 })
    expect((await getLead(ctx, leads[0]!.id)).firstName).toBe('Dana')

    await importLeads(ctx, {
      fileName: 'fix.csv',
      mapping,
      overwrite: true,
      rows: [row('dana@larkspur.co', 'Danielle')],
    })
    expect((await getLead(ctx, leads[0]!.id)).firstName).toBe('Danielle')

    const lists = await listLists(ctx)
    expect(lists).toEqual([expect.objectContaining({ name: 'Logistics Q1', size: 2 })])
    expect((await listLeads(ctx, { listId: lists[0]!.id })).leads).toHaveLength(2)
  })

  it('requires an email column and keeps workspaces apart', async () => {
    const a = await ownerCtx('Sol')
    const b = await ownerCtx('Tam')
    await expect(
      importLeads(a, { fileName: 'x.csv', mapping: { Name: 'firstName' }, rows: [] }),
    ).rejects.toMatchObject({ code: 'invalid_input' })

    const lead = await createLead(a, { email: 'shared@acme.io', firstName: 'Ana' })
    await expect(createLead(a, { email: 'SHARED@acme.io' })).rejects.toMatchObject({
      code: 'conflict',
    })
    await createLead(b, { email: 'shared@acme.io' })
    await expect(getLead(b, lead.id)).rejects.toMatchObject({ code: 'not_found' })
    expect((await listLeads(b)).leads.map((l) => l.firstName)).toEqual([null])
  })

  it('pages with a keyset cursor', async () => {
    const ctx = await ownerCtx('Uma')
    await importLeads(ctx, {
      fileName: 'many.csv',
      mapping: { Email: 'email' },
      rows: Array.from({ length: 120 }, (_, i) => ({ Email: `lead${i}@example.io` })),
    })
    const seen = new Set<string>()
    let cursor: string | undefined
    for (let i = 0; i < 5; i++) {
      const page = await listLeads(ctx, { limit: 50, cursor })
      page.leads.forEach((l) => seen.add(l.id))
      if (!page.nextCursor) break
      cursor = page.nextCursor
    }
    expect(seen.size).toBe(120)
  })
})
