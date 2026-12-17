import { and, eq, getDb } from '@sendry/db'
import { workspaceMember, type WorkspaceRole } from '@sendry/db/schema'
import { forbidden } from './errors'

export type Actor =
  { type: 'user'; id: string } | { type: 'api_key'; id: string } | { type: 'system'; id: null }

/**
 * Every tenant-scoped service takes a Ctx first. It is only ever built by `resolveContext`
 * (or `systemContext` in the worker), so holding one proves membership was checked.
 */
export type Ctx = Readonly<{
  workspaceId: string
  actor: Actor
  role: WorkspaceRole
}>

const RANK: Record<WorkspaceRole, number> = { member: 1, admin: 2, owner: 3 }

export function hasRole(ctx: Ctx, min: WorkspaceRole): boolean {
  return RANK[ctx.role] >= RANK[min]
}

export function requireRole(ctx: Ctx, min: WorkspaceRole): void {
  if (!hasRole(ctx, min)) throw forbidden(`This action needs the ${min} role`)
}

/** Build a Ctx for a user in a workspace, or throw `forbidden` when they are not a member. */
export async function resolveContext(userId: string, workspaceId: string): Promise<Ctx> {
  const db = getDb()
  const [membership] = await db
    .select({ role: workspaceMember.role })
    .from(workspaceMember)
    .where(and(eq(workspaceMember.userId, userId), eq(workspaceMember.workspaceId, workspaceId)))
    .limit(1)
  if (!membership) throw forbidden('You are not a member of this workspace')
  const ctx: Ctx = { workspaceId, role: membership.role, actor: { type: 'user', id: userId } }
  return Object.freeze(ctx)
}

/** Background jobs act as the system with owner rights inside one workspace. */
export function systemContext(workspaceId: string): Ctx {
  const ctx: Ctx = { workspaceId, role: 'owner', actor: { type: 'system', id: null } }
  return Object.freeze(ctx)
}
