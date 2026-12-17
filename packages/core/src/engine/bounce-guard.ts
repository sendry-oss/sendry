import { and, eq, getDb, inArray, sql } from '@sendry/db'
import { campaign, mailbox, message } from '@sendry/db/schema'
import { setCampaignStatus } from '../campaigns'

/** Pause when hard bounces pass this share of sends, once there are enough sends to judge. */
export const BOUNCE_PAUSE_RATE = 0.03
export const BOUNCE_MIN_SENDS = 100
const MAILBOX_WINDOW_MS = 7 * 86_400_000

type Counts = { sent: number; bounced: number }

const over = ({ sent, bounced }: Counts) =>
  sent >= BOUNCE_MIN_SENDS && bounced / sent > BOUNCE_PAUSE_RATE

const reason = ({ sent, bounced }: Counts, scope: string) =>
  `Paused automatically: ${bounced} of ${sent} emails bounced ${scope} (${((bounced / sent) * 100).toFixed(1)}%). Clean the list or check the domain, then resume.`

/**
 * Pauses a mailbox (bounce rate over the last 7 days) or a campaign (over its life) whose hard
 * bounces pass 3% of at least 100 sends. A high bounce rate gets a domain blocklisted fast, so
 * this runs after every hard bounce.
 */
export async function checkBounceRate(
  ids: { mailboxId: string | null; campaignId: string | null },
  now = new Date(),
) {
  const db = getDb()
  const counts = (where: ReturnType<typeof and>) =>
    db
      .select({
        sent: sql<number>`count(*)::int`,
        bounced: sql<number>`count(*) filter (where ${message.status} = 'bounced')::int`,
      })
      .from(message)
      .where(
        and(where, eq(message.direction, 'outbound'), inArray(message.status, ['sent', 'bounced'])),
      )
      .then((r) => r[0] ?? { sent: 0, bounced: 0 })

  const paused: { mailbox?: boolean; campaign?: boolean } = {}
  if (ids.mailboxId) {
    const c = await counts(
      and(
        eq(message.mailboxId, ids.mailboxId),
        // Emails refused at send time never get a sentAt; they count from when they bounced.
        sql`coalesce(${message.sentAt}, ${message.updatedAt}) >= ${new Date(now.getTime() - MAILBOX_WINDOW_MS).toISOString()}::timestamptz`,
      ),
    )
    if (over(c)) {
      const res = await db
        .update(mailbox)
        .set({ status: 'paused', statusReason: reason(c, 'in the last 7 days') })
        .where(and(eq(mailbox.id, ids.mailboxId), eq(mailbox.status, 'active')))
        .returning({ id: mailbox.id })
      paused.mailbox = res.length > 0
    }
  }
  if (ids.campaignId) {
    const c = await counts(eq(message.campaignId, ids.campaignId))
    if (over(c)) {
      const [row] = await db
        .select({ status: campaign.status })
        .from(campaign)
        .where(eq(campaign.id, ids.campaignId))
      if (row?.status === 'active') {
        await setCampaignStatus(ids.campaignId, 'paused', reason(c, 'in this campaign'))
        paused.campaign = true
      }
    }
  }
  return paused
}
