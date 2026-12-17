import { QueueEvents, Worker } from 'bullmq'
import nodemailer from 'nodemailer'
import { afterAll, describe, expect, it } from 'vitest'
import { createLogger } from '@sendry/config'
import { closeQueues, createWorkerConnection, enqueue, getQueue, QUEUE_PREFIX } from '@sendry/queue'
import { createEmailProcessor, setSystemTransport } from './processors/email'

describe('email worker', () => {
  const sent: unknown[] = []
  let worker: Worker | undefined
  let events: QueueEvents | undefined

  afterAll(async () => {
    await worker?.close()
    await events?.close()
    await getQueue('email').obliterate({ force: true })
    await closeQueues()
  })

  it('delivers queued system email through the configured transport', async () => {
    const transport = nodemailer.createTransport({ jsonTransport: true })
    const original = transport.sendMail.bind(transport)
    transport.sendMail = (async (msg: Parameters<typeof original>[0]) => {
      sent.push(msg)
      return original(msg)
    }) as typeof transport.sendMail
    setSystemTransport(transport)

    await getQueue('email').obliterate({ force: true })
    worker = new Worker('email', createEmailProcessor(createLogger('test', 'silent')), {
      connection: createWorkerConnection(),
      prefix: QUEUE_PREFIX,
    })
    events = new QueueEvents('email', {
      connection: createWorkerConnection(),
      prefix: QUEUE_PREFIX,
    })
    await events.waitUntilReady()

    const job = await enqueue('email', {
      kind: 'system-email',
      to: 'someone@example.test',
      subject: 'Hello',
      text: 'Body',
    })
    const result = await job.waitUntilFinished(events, 10_000)

    expect(result).toMatchObject({ delivered: true })
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ to: 'someone@example.test', subject: 'Hello' })
  })
})
