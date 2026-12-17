import { z } from 'zod'
import { and, asc, eq, getDb } from '@sendry/db'
import { invitation, user, workspace, workspaceMember } from '@sendry/db/schema'
import { recordAudit } from './audit'
import { requireRole, type Ctx } from './context'
import { notFound } from './errors'

export type WorkspaceSummary = { id: string; name: string; slug: string; role: string }

/** Workspaces a user belongs to. Not tenant-scoped: it is the entry point that picks a tenant. */
export async function listUserWorkspaces(userId: string): Promise<WorkspaceSummary[]> {
  return getDb()
    .select({
      id: workspace.id,
      name: workspace.name,
      slug: workspace.slug,
      role: workspaceMember.role,
    })
    .from(workspaceMember)
    .innerJoin(workspace, eq(workspace.id, workspaceMember.workspaceId))
    .where(eq(workspaceMember.userId, userId))
    .orderBy(asc(workspace.createdAt))
}

export async function getWorkspace(ctx: Ctx) {
  const [row] = await getDb()
    .select()
    .from(workspace)
    .where(eq(workspace.id, ctx.workspaceId))
    .limit(1)
  if (!row) throw notFound('Workspace')
  return row
}

export async function listMembers(ctx: Ctx) {
  return getDb()
    .select({
      id: workspaceMember.id,
      userId: user.id,
      name: user.name,
      email: user.email,
      image: user.image,
      role: workspaceMember.role,
      joinedAt: workspaceMember.createdAt,
    })
    .from(workspaceMember)
    .innerJoin(user, eq(user.id, workspaceMember.userId))
    .where(eq(workspaceMember.workspaceId, ctx.workspaceId))
    .orderBy(asc(workspaceMember.createdAt))
}

export async function listPendingInvitations(ctx: Ctx) {
  return getDb()
    .select({
      id: invitation.id,
      email: invitation.email,
      role: invitation.role,
      expiresAt: invitation.expiresAt,
      createdAt: invitation.createdAt,
    })
    .from(invitation)
    .where(and(eq(invitation.workspaceId, ctx.workspaceId), eq(invitation.status, 'pending')))
    .orderBy(asc(invitation.createdAt))
}

export const updateWorkspaceInput = z.object({
  name: z.string().trim().min(1, 'Name is required').max(80),
})

export async function updateWorkspace(ctx: Ctx, input: z.input<typeof updateWorkspaceInput>) {
  requireRole(ctx, 'admin')
  const data = updateWorkspaceInput.parse(input)
  const [row] = await getDb()
    .update(workspace)
    .set({ name: data.name })
    .where(eq(workspace.id, ctx.workspaceId))
    .returning()
  if (!row) throw notFound('Workspace')
  await recordAudit(ctx, 'workspace.updated', { type: 'workspace', id: row.id }, data)
  return row
}

/** URL-safe slug with a random suffix so names never collide. */
export function slugify(name: string): string {
  const base =
    name
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^\w\s-]/g, '')
      .trim()
      .replace(/[\s_-]+/g, '-')
      .slice(0, 40)
      .replace(/^-|-$/g, '') || 'workspace'
  return `${base}-${Math.random().toString(36).slice(2, 8)}`
}

/**
 * Public preview of an invitation for the accept page. Knowing the (random UUID) id is the
 * capability; only non-sensitive fields are returned.
 */
export async function getInvitationPreview(invitationId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(invitationId)) return null
  const [row] = await getDb()
    .select({
      id: invitation.id,
      email: invitation.email,
      role: invitation.role,
      status: invitation.status,
      expiresAt: invitation.expiresAt,
      workspaceName: workspace.name,
      inviterName: user.name,
    })
    .from(invitation)
    .innerJoin(workspace, eq(workspace.id, invitation.workspaceId))
    .innerJoin(user, eq(user.id, invitation.inviterId))
    .where(eq(invitation.id, invitationId))
    .limit(1)
  if (!row) return null
  return { ...row, expired: row.expiresAt.getTime() < Date.now() }
}
