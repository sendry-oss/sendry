import { Queue, type ConnectionOptions, type JobsOptions } from 'bullmq'
import { Redis } from 'ioredis'

/**
 * Every queue and its job payload, shared by producers (web, core) and consumers (worker).
 * Separate queues keep slow work (AI, imports) from delaying sends.
 */
export type QueuePayloads = {
  system:
    | { kind: 'heartbeat' }
    | { kind: 'noop'; note?: string }
    | { kind: 'tick' }
    | { kind: 'sweep' }
    | { kind: 'reconcile' }
    | { kind: 'inbox-sync' }
  /** One campaign email. The job id is the message id, so a message is enqueued at most once. */
  send: { kind: 'send'; messageId: string }
  email: {
    kind: 'system-email'
    to: string
    subject: string
    text: string
    html?: string
  }
}

export type QueueName = keyof QueuePayloads
export const QUEUE_NAMES = ['system', 'email', 'send'] as const satisfies readonly QueueName[]

export const DEFAULT_JOB_OPTIONS: JobsOptions = {
  attempts: 5,
  backoff: { type: 'exponential', delay: 5_000 },
  removeOnComplete: { age: 24 * 3600, count: 1_000 },
  removeOnFail: { age: 7 * 24 * 3600 },
}

const g = globalThis as unknown as {
  __sendryRedis?: Redis
  __sendryQueues?: Map<string, Queue>
}

/** Shared connection for producers. Workers create their own (blocking) connections. */
export function getRedis(url = process.env.REDIS_URL ?? 'redis://localhost:6379'): Redis {
  g.__sendryRedis ??= new Redis(url, { maxRetriesPerRequest: null })
  return g.__sendryRedis
}

export function createWorkerConnection(
  url = process.env.REDIS_URL ?? 'redis://localhost:6379',
): ConnectionOptions {
  return new Redis(url, { maxRetriesPerRequest: null })
}

export function getQueue<N extends QueueName>(name: N): Queue<QueuePayloads[N]> {
  g.__sendryQueues ??= new Map()
  let q = g.__sendryQueues.get(name)
  if (!q) {
    q = new Queue(name, {
      connection: getRedis(),
      prefix: 'sendry',
      defaultJobOptions: DEFAULT_JOB_OPTIONS,
    })
    g.__sendryQueues.set(name, q)
  }
  return q as Queue<QueuePayloads[N]>
}

export async function enqueue<N extends QueueName>(
  name: N,
  data: QueuePayloads[N],
  opts?: JobsOptions & { jobName?: string },
) {
  const { jobName, ...rest } = opts ?? {}
  return getQueue(name).add(
    (jobName ?? (data as { kind: string }).kind) as never,
    data as never,
    rest,
  )
}

/**
 * Enqueues campaign sends. Completed and failed send jobs are removed at once so the sweeper
 * can enqueue the same message id again; the database claim makes duplicates harmless.
 */
export async function enqueueSends(messageIds: string[]) {
  if (messageIds.length === 0) return
  await getQueue('send').addBulk(
    messageIds.map((messageId) => ({
      name: 'send',
      data: { kind: 'send' as const, messageId },
      opts: { jobId: messageId, attempts: 1, removeOnComplete: true, removeOnFail: true },
    })),
  )
}

export async function closeQueues() {
  await Promise.all([...(g.__sendryQueues?.values() ?? [])].map((q) => q.close()))
  g.__sendryQueues?.clear()
  await g.__sendryRedis?.quit()
  g.__sendryRedis = undefined
}

export const QUEUE_PREFIX = 'sendry'

/** Redis key the worker refreshes on every heartbeat job (expires after 3 minutes). */
export const HEARTBEAT_KEY = 'sendry:worker:heartbeat'

export type WorkerStatus =
  { state: 'running'; lastBeat: Date } | { state: 'stopped' } | { state: 'unknown' }

/** Whether a worker has checked in recently. Never throws and never waits long on Redis. */
export async function getWorkerStatus(timeoutMs = 800): Promise<WorkerStatus> {
  try {
    const value = await Promise.race([
      getRedis().get(HEARTBEAT_KEY),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), timeoutMs)),
    ])
    return value ? { state: 'running', lastBeat: new Date(value) } : { state: 'stopped' }
  } catch {
    return { state: 'unknown' }
  }
}
