import type { Job } from 'bullmq'
import type { Logger } from '@sendry/config'
import { getRedis, HEARTBEAT_KEY, type QueuePayloads } from '@sendry/queue'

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
    }
  }
}
