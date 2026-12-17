import { serve } from '@hono/node-server'
import { Worker, type Processor } from 'bullmq'
import { createLogger, env } from '@sendry/config'
import { closeDb } from '@sendry/db'
import {
  closeQueues,
  createWorkerConnection,
  getQueue,
  QUEUE_PREFIX,
  type QueueName,
} from '@sendry/queue'
import { createEmailProcessor } from './processors/email'
import { createSendProcessor } from './processors/send'
import { createSystemProcessor } from './processors/system'
import { createServer } from './server'

const log = createLogger('worker')

/** Concurrency per queue. Large installs can run dedicated workers per queue later. */
const PROCESSORS: { [N in QueueName]: { processor: Processor; concurrency: number } } = {
  system: { processor: createSystemProcessor(log), concurrency: 1 },
  email: { processor: createEmailProcessor(log), concurrency: 5 },
  // Each send holds an SMTP connection for a few seconds; mailboxes pace themselves via gaps.
  send: { processor: createSendProcessor(log), concurrency: 10 },
}

async function main() {
  env() // fail fast on bad configuration

  const workers = (Object.keys(PROCESSORS) as QueueName[]).map((name) => {
    const { processor, concurrency } = PROCESSORS[name]
    const worker = new Worker(name, processor, {
      connection: createWorkerConnection(),
      prefix: QUEUE_PREFIX,
      concurrency,
    })
    worker.on('failed', (job, err) =>
      log.error({ queue: name, jobId: job?.id, attempts: job?.attemptsMade, err }, 'Job failed'),
    )
    worker.on('error', (err) => log.error({ queue: name, err }, 'Worker error'))
    return worker
  })

  // Repeatable system jobs: heartbeat, the send scheduler and its safety nets.
  const system = getQueue('system')
  const every = {
    heartbeat: 60_000,
    tick: 60_000,
    sweep: 120_000,
    reconcile: 300_000,
    'inbox-sync': 60_000,
  }
  for (const [kind, ms] of Object.entries(every)) {
    await system.upsertJobScheduler(
      kind,
      { every: ms },
      { name: kind, data: { kind } as never, opts: { removeOnComplete: 100, removeOnFail: 100 } },
    )
  }

  const port = Number(process.env.WORKER_PORT ?? 3001)
  const server = serve({ fetch: createServer().fetch, port })
  log.info({ port, queues: Object.keys(PROCESSORS) }, 'Worker started')

  let stopping = false
  const shutdown = async (signal: string) => {
    if (stopping) return
    stopping = true
    log.info({ signal }, 'Shutting down: finishing active jobs')
    const force = setTimeout(() => {
      log.error('Shutdown timed out, exiting')
      process.exit(1)
    }, 30_000)
    force.unref()
    server.close()
    // close() waits for in-flight jobs, so a deploy never cuts a send in half.
    await Promise.allSettled(workers.map((w) => w.close()))
    await closeQueues()
    await closeDb()
    log.info('Worker stopped')
    process.exit(0)
  }
  process.on('SIGTERM', () => void shutdown('SIGTERM'))
  process.on('SIGINT', () => void shutdown('SIGINT'))
}

main().catch((err) => {
  log.fatal({ err }, 'Worker failed to start')
  process.exit(1)
})
