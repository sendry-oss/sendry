import type { Job } from 'bullmq'
import type { Logger } from '@sendry/config'
import { reconcileSending, schedulerTick, sweepQueued } from '@sendry/core'
import { enqueueSends, getRedis, HEARTBEAT_KEY, type QueuePayloads } from '@sendry/queue'
import { syncAllInboxes } from './inbox'

export { HEARTBEAT_KEY }

export function createSystemProcessor(log: Logger) {
  return async (job: Job<QueuePayloads['system']>) => {
    switch (job.data.kind) {
      case 'heartbeat':
        // The web app's health page reads this to show whether workers are alive.
        await getRedis().set(HEARTBEAT_KEY, new Date().toISOString(), 'EX', 180)
        return { ok: true }
      case 'noop':
        log.debug({ note: job.data.note }, 'noop job')
        return { ok: true }
      case 'tick': {
        // One tick at a time across workers; overlapping ticks are safe but wasteful.
        const lock = await getRedis().set('sendry:lock:tick', '1', 'PX', 55_000, 'NX')
        if (!lock) return { skipped: true }
        try {
          const res = await schedulerTick()
          await enqueueSends(res.queued)
          if (res.queued.length || res.completedCampaigns.length) log.info(res, 'Scheduler tick')
          return { queued: res.queued.length }
        } finally {
          await getRedis().del('sendry:lock:tick')
        }
      }
      case 'sweep': {
        const ids = await sweepQueued()
        await enqueueSends(ids)
        if (ids.length) log.warn({ count: ids.length }, 'Re-enqueued queued messages')
        return { requeued: ids.length }
      }
      case 'reconcile': {
        const res = await reconcileSending()
        if (res.sent || res.assumed) log.warn(res, 'Reconciled interrupted sends')
        return res
      }
      case 'inbox-sync':
        return syncAllInboxes(log)
    }
  }
}
