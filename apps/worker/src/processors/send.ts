import type { Job } from 'bullmq'
import type { Logger } from '@sendry/config'
import { sendMessage } from '@sendry/core'
import type { QueuePayloads } from '@sendry/queue'

export function createSendProcessor(log: Logger) {
  return async (job: Job<QueuePayloads['send']>) => {
    const outcome = await sendMessage(job.data.messageId)
    if (outcome !== 'sent' && outcome !== 'skipped')
      log.info({ messageId: job.data.messageId, outcome }, 'Send outcome')
    // 'retry' leaves the message queued; the sweeper re-enqueues it after a short delay.
    return { outcome }
  }
}
