'use server'

import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { refresh } from 'next/cache'
import { z } from 'zod'
import {
  addLeadsToCampaign,
  archiveCampaign,
  createCampaign,
  launchCampaign,
  launchProblems,
  pauseCampaign,
  previewStep,
  saveSequence,
  sendTestEmail,
  setCampaignMailboxes,
  updateCampaign,
  type CampaignSettingsInput,
  type SequenceInput,
  addToBlocklist,
  addToList,
  createLead,
  createList,
  deleteLeads,
  deleteList,
  importLeads,
  listLeads,
  removeFromBlocklist,
  setLeadStatus,
  updateLead,
  type ImportInput,
  type LeadInput,
  type LeadQuery,
  createMailbox,
  deleteMailbox,
  requireRole,
  SendryError,
  setMailboxStatus,
  slugify,
  updateMailbox,
  updateWorkspace,
  type MailboxInput,
  type MailboxSettingsInput,
} from '@sendry/core'
import { getAuth, requireContext, requireSession } from './auth'

export type ActionResult<T = undefined> = { ok: true; data?: T } | { ok: false; error: string }

async function run<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    const data = await fn()
    refresh()
    return { ok: true, data }
  } catch (err) {
    // redirect() and notFound() throw control-flow errors that must propagate.
    if (err && typeof err === 'object' && 'digest' in err) throw err
    if (err instanceof SendryError) return { ok: false, error: err.message }
    if (err instanceof z.ZodError)
      return { ok: false, error: err.issues[0]?.message ?? 'Invalid input' }
    const message = (err as { body?: { message?: string } })?.body?.message
    if (message) return { ok: false, error: message }
    console.error(err)
    return { ok: false, error: 'Something went wrong. Please try again.' }
  }
}

const nameSchema = z.string().trim().min(1, 'Name is required').max(80)

export async function createWorkspaceAction(name: string) {
  const result = await run(async () => {
    await requireSession()
    const clean = nameSchema.parse(name)
    const ws = await getAuth().api.createOrganization({
      headers: await headers(),
      body: { name: clean, slug: slugify(clean) },
    })
    if (!ws) throw new SendryError('conflict', 'Could not create workspace')
    await getAuth().api.setActiveOrganization({
      headers: await headers(),
      body: { organizationId: ws.id },
    })
    return ws.id
  })
  if (result.ok) redirect('/home')
  return result
}

export async function switchWorkspaceAction(workspaceId: string) {
  const result = await run(async () => {
    await getAuth().api.setActiveOrganization({
      headers: await headers(),
      body: { organizationId: z.uuid().parse(workspaceId) },
    })
  })
  if (result.ok) redirect('/home')
  return result
}

export async function renameWorkspaceAction(name: string) {
  return run(async () => {
    const { ctx } = await requireContext()
    await updateWorkspace(ctx, { name })
  })
}

const roleSchema = z.enum(['member', 'admin', 'owner'])

export async function inviteMemberAction(input: { email: string; role: string }) {
  return run(async () => {
    const { ctx } = await requireContext()
    requireRole(ctx, 'admin')
    const email = z.email('Enter a valid email').parse(input.email.trim().toLowerCase())
    const role = roleSchema.parse(input.role)
    if (role === 'owner') requireRole(ctx, 'owner')
    const invite = await getAuth().api.createInvitation({
      headers: await headers(),
      body: { email, role, organizationId: ctx.workspaceId },
    })
    return { id: invite.id }
  })
}

export async function cancelInvitationAction(invitationId: string) {
  return run(async () => {
    const { ctx } = await requireContext()
    requireRole(ctx, 'admin')
    await getAuth().api.cancelInvitation({
      headers: await headers(),
      body: { invitationId: z.uuid().parse(invitationId) },
    })
  })
}

export async function updateMemberRoleAction(memberId: string, role: string) {
  return run(async () => {
    const { ctx } = await requireContext()
    requireRole(ctx, 'admin')
    const parsed = roleSchema.parse(role)
    if (parsed === 'owner') requireRole(ctx, 'owner')
    await getAuth().api.updateMemberRole({
      headers: await headers(),
      body: { memberId: z.uuid().parse(memberId), role: parsed, organizationId: ctx.workspaceId },
    })
  })
}

export async function removeMemberAction(memberId: string) {
  return run(async () => {
    const { ctx } = await requireContext()
    requireRole(ctx, 'admin')
    await getAuth().api.removeMember({
      headers: await headers(),
      body: { memberIdOrEmail: z.uuid().parse(memberId), organizationId: ctx.workspaceId },
    })
  })
}

export async function leaveWorkspaceAction() {
  const result = await run(async () => {
    const { ctx } = await requireContext()
    await getAuth().api.leaveOrganization({
      headers: await headers(),
      body: { organizationId: ctx.workspaceId },
    })
  })
  if (result.ok) redirect('/onboarding')
  return result
}

export async function updateProfileAction(name: string) {
  return run(async () => {
    await requireSession()
    await getAuth().api.updateUser({
      headers: await headers(),
      body: { name: nameSchema.parse(name) },
    })
  })
}

export async function changePasswordAction(input: {
  currentPassword: string
  newPassword: string
}) {
  return run(async () => {
    await requireSession()
    const newPassword = z
      .string()
      .min(8, 'Use at least 8 characters')
      .max(128)
      .parse(input.newPassword)
    await getAuth().api.changePassword({
      headers: await headers(),
      body: { currentPassword: input.currentPassword, newPassword, revokeOtherSessions: true },
    })
  })
}

export async function acceptInvitationAction(invitationId: string) {
  const result = await run(async () => {
    await requireSession()
    const res = await getAuth().api.acceptInvitation({
      headers: await headers(),
      body: { invitationId: z.uuid().parse(invitationId) },
    })
    if (res?.member) {
      await getAuth().api.setActiveOrganization({
        headers: await headers(),
        body: { organizationId: res.member.organizationId },
      })
    }
  })
  if (result.ok) redirect('/home')
  return result
}

// ---------------------------------------------------------------------------------------------
// Mailboxes

export async function connectMailboxAction(input: MailboxInput) {
  return run(async () => {
    const { ctx } = await requireContext()
    const box = await createMailbox(ctx, input)
    return box.id
  })
}

export async function updateMailboxAction(id: string, input: MailboxSettingsInput) {
  return run(async () => {
    const { ctx } = await requireContext()
    await updateMailbox(ctx, z.uuid().parse(id), input)
  })
}

export async function setMailboxStatusAction(id: string, status: 'active' | 'paused') {
  return run(async () => {
    const { ctx } = await requireContext()
    await setMailboxStatus(ctx, z.uuid().parse(id), z.enum(['active', 'paused']).parse(status))
  })
}

export async function deleteMailboxAction(id: string) {
  return run(async () => {
    const { ctx } = await requireContext()
    await deleteMailbox(ctx, z.uuid().parse(id))
  })
}

// ---------------------------------------------------------------------------------------------
// Leads

export async function importLeadsAction(input: ImportInput) {
  return run(async () => {
    const { ctx } = await requireContext()
    const { errors, ...rest } = await importLeads(ctx, input)
    return { ...rest, errors: errors.slice(0, 50) }
  })
}

export async function listLeadsAction(query: LeadQuery) {
  // Read-only: no refresh() needed, but keep the same error handling.
  try {
    const { ctx } = await requireContext()
    return { ok: true as const, data: await listLeads(ctx, query) }
  } catch (err) {
    if (err && typeof err === 'object' && 'digest' in err) throw err
    return { ok: false as const, error: err instanceof Error ? err.message : 'Failed to load' }
  }
}

export async function createLeadAction(input: LeadInput, listId?: string) {
  return run(async () => {
    const { ctx } = await requireContext()
    await createLead(ctx, input, { listId: listId ? z.uuid().parse(listId) : undefined })
  })
}

export async function updateLeadAction(id: string, input: Partial<LeadInput>) {
  return run(async () => {
    const { ctx } = await requireContext()
    await updateLead(ctx, z.uuid().parse(id), input)
  })
}

export async function deleteLeadsAction(ids: string[]) {
  return run(async () => {
    const { ctx } = await requireContext()
    return deleteLeads(ctx, z.array(z.uuid()).max(1000).parse(ids))
  })
}

export async function setLeadStatusAction(id: string, status: 'active' | 'do_not_contact') {
  return run(async () => {
    const { ctx } = await requireContext()
    await setLeadStatus(ctx, z.uuid().parse(id), z.enum(['active', 'do_not_contact']).parse(status))
  })
}

export async function addToListAction(listId: string, leadIds: string[]) {
  return run(async () => {
    const { ctx } = await requireContext()
    await addToList(ctx, z.uuid().parse(listId), z.array(z.uuid()).max(1000).parse(leadIds))
  })
}

export async function createListAction(name: string) {
  return run(async () => {
    const { ctx } = await requireContext()
    return (await createList(ctx, name)).id
  })
}

export async function deleteListAction(id: string) {
  return run(async () => {
    const { ctx } = await requireContext()
    await deleteList(ctx, z.uuid().parse(id))
  })
}

export async function addToBlocklistAction(values: string) {
  return run(async () => {
    const { ctx } = await requireContext()
    return addToBlocklist(ctx, z.string().max(100_000).parse(values), 'Added manually')
  })
}

export async function removeFromBlocklistAction(id: string) {
  return run(async () => {
    const { ctx } = await requireContext()
    await removeFromBlocklist(ctx, z.uuid().parse(id))
  })
}

// ---------------------------------------------------------------------------------------------
// Campaigns

export async function createCampaignAction(name: string, timezone?: string) {
  const result = await run(async () => {
    const { ctx } = await requireContext()
    return (await createCampaign(ctx, name, { timezone })).id
  })
  if (result.ok) redirect(`/campaigns/${result.data}`)
  return result
}

export async function saveSequenceAction(id: string, steps: SequenceInput) {
  return run(async () => {
    const { ctx } = await requireContext()
    await saveSequence(ctx, z.uuid().parse(id), steps)
  })
}

export async function updateCampaignAction(id: string, input: CampaignSettingsInput) {
  return run(async () => {
    const { ctx } = await requireContext()
    await updateCampaign(ctx, z.uuid().parse(id), input)
  })
}

export async function setCampaignMailboxesAction(id: string, mailboxIds: string[]) {
  return run(async () => {
    const { ctx } = await requireContext()
    await setCampaignMailboxes(ctx, z.uuid().parse(id), mailboxIds)
  })
}

export async function addListToCampaignAction(id: string, listId: string) {
  return run(async () => {
    const { ctx } = await requireContext()
    return addLeadsToCampaign(ctx, z.uuid().parse(id), { listId: z.uuid().parse(listId) })
  })
}

/** Launches or resumes, or returns what has to be fixed first. */
export async function launchCampaignAction(id: string) {
  return run(async () => {
    const { ctx } = await requireContext()
    const campaignId = z.uuid().parse(id)
    const problems = await launchProblems(ctx, campaignId)
    if (problems.length === 0) await launchCampaign(ctx, campaignId)
    return { problems }
  })
}

export async function pauseCampaignAction(id: string) {
  return run(async () => {
    const { ctx } = await requireContext()
    await pauseCampaign(ctx, z.uuid().parse(id))
  })
}

export async function archiveCampaignAction(id: string) {
  const result = await run(async () => {
    const { ctx } = await requireContext()
    await archiveCampaign(ctx, z.uuid().parse(id))
  })
  if (result.ok) redirect('/campaigns')
  return result
}

export async function previewStepAction(id: string, position: number) {
  try {
    const { ctx } = await requireContext()
    return { ok: true as const, data: await previewStep(ctx, z.uuid().parse(id), position) }
  } catch (err) {
    if (err && typeof err === 'object' && 'digest' in err) throw err
    return { ok: false as const, error: err instanceof Error ? err.message : 'Preview failed' }
  }
}

export async function sendTestEmailAction(
  id: string,
  input: { position: number; to: string; mailboxId: string },
) {
  return run(async () => {
    const { ctx } = await requireContext()
    await sendTestEmail(ctx, z.uuid().parse(id), input)
  })
}
