import { and, eq, getDb, inArray } from '@sendry/db'
import { campaignLead, event, lead, message } from '@sendry/db/schema'
import { verifyUnsubscribeToken } from './tokens'

export type UnsubscribeResult =
  { ok: true; email: string; already: boolean } | { ok: false; reason: 'invalid' }

/**
 * One-click unsubscribe from a signed link. Marks the lead unsubscribed in its workspace, ends
 * every campaign they are in, and cancels anything queued for them. Idempotent.
 */
export async function unsubscribeByToken(
  token: string,
  now = new Date(),
): Promise<UnsubscribeResult> {
  const messageId = verifyUnsubscribeToken(token)
  if (!messageId) return { ok: false, reason: 'invalid' }
  const db = getDb()
  const [msg] = await db.select().from(message).where(eq(message.id, messageId))
  if (!msg?.leadId) return { ok: false, reason: 'invalid' }
  const leadId = msg.leadId
  return db.transaction(async (tx) => {
    const [l] = await tx.select().from(lead).where(eq(lead.id, leadId))
    if (!l) return { ok: false as const, reason: 'invalid' as const }
    if (l.status === 'unsubscribed') return { ok: true as const, email: l.email, already: true }
    await tx.update(lead).set({ status: 'unsubscribed' }).where(eq(lead.id, l.id))
    const stopped = await tx
      .update(campaignLead)
      .set({
        state: 'unsubscribed',
        stoppedReason: 'Unsubscribed',
        nextSendAt: null,
        updatedAt: now,
      })
      .where(
        and(
          eq(campaignLead.leadId, l.id),
          inArray(campaignLead.state, ['pending', 'waiting', 'in_progress']),
        ),
      )
      .returning({ id: campaignLead.id })
    if (stopped.length) {
      await tx
        .update(message)
        .set({ status: 'cancelled', error: 'Unsubscribed', idempotencyKey: null, updatedAt: now })
        .where(
          and(
            inArray(
              message.campaignLeadId,
              stopped.map((s) => s.id),
            ),
            eq(message.status, 'queued'),
          ),
        )
    }
    await tx.insert(event).values({
      workspaceId: l.workspaceId,
      type: 'unsubscribe',
      campaignId: msg.campaignId,
      leadId: l.id,
      mailboxId: msg.mailboxId,
      messageId: msg.id,
      data: { via: 'link' },
      createdAt: now,
    })
    return { ok: true as const, email: l.email, already: false }
  })
}
