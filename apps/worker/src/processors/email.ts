import nodemailer, { type Transporter } from 'nodemailer'
import type { Job } from 'bullmq'
import { env, type Logger } from '@sendry/config'
import type { QueuePayloads } from '@sendry/queue'

let transport: Transporter | null | undefined

/** SMTP transport for system email, or null to log messages instead (zero-config self-hosting). */
export function getSystemTransport(): Transporter | null {
  if (transport !== undefined) return transport
  const url = env().SYSTEM_SMTP_URL
  transport = url ? nodemailer.createTransport(url) : null
  return transport
}

export function setSystemTransport(t: Transporter | null) {
  transport = t
}

export function createEmailProcessor(log: Logger) {
  return async (job: Job<QueuePayloads['email']>) => {
    const { to, subject, text, html } = job.data
    const t = getSystemTransport()
    if (!t) {
      // No SMTP configured: print the email so local and first-run installs still work.
      log.info({ to, subject }, `System email (SYSTEM_SMTP_URL not set):\n\n${text}\n`)
      return { delivered: false, logged: true }
    }
    const info = await t.sendMail({ from: env().SYSTEM_EMAIL_FROM, to, subject, text, html })
    log.info({ to, subject, messageId: info.messageId }, 'System email sent')
    return { delivered: true, messageId: info.messageId as string }
  }
}
