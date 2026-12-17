import { getDb } from '@sendry/db'
import { auditLog } from '@sendry/db/schema'
import type { Ctx } from './context'

export async function recordAudit(
  ctx: Ctx,
  action: string,
  target?: { type: string; id: string },
  data?: Record<string, unknown>,
) {
  await getDb().insert(auditLog).values({
    workspaceId: ctx.workspaceId,
    actorType: ctx.actor.type,
    actorId: ctx.actor.id,
    action,
    targetType: target?.type,
    targetId: target?.id,
    data,
  })
}
