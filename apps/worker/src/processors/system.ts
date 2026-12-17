import type { Job } from 'bullmq'
import type { Logger } from '@sendry/config'
import { getRedis, type QueuePayloads } from '@sendry/queue'

export const HEARTBEAT_KEY = 'sendry:worker:heartbeat'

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
    }
  }
}
