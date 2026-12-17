import type { Logger } from '@sendry/config'
import { mailboxesDueForSync, syncMailbox } from '@sendry/core'

const CONCURRENCY = 5

/** Syncs every mailbox that is due, a few at a time. One failing mailbox never blocks others. */
export async function syncAllInboxes(log: Logger) {
  const ids = await mailboxesDueForSync()
  let synced = 0
  let failed = 0
  const queue = [...ids]
  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, queue.length) }, async () => {
      for (let id = queue.shift(); id; id = queue.shift()) {
        try {
          const res = await syncMailbox(id)
          synced++
          if (res.handled) log.info({ mailboxId: id, ...res }, 'Inbox synced')
        } catch (err) {
          failed++
          log.warn(
            { mailboxId: id, err: err instanceof Error ? err.message : err },
            'Inbox sync failed',
          )
        }
      }
    }),
  )
  return { synced, failed }
}
