import { enqueue } from '@sendry/queue'

/** System email (invites, password resets) goes through the worker so a slow SMTP never blocks a request. */
export async function queueSystemEmail(msg: {
  to: string
  subject: string
  text: string
  html?: string
}) {
  await enqueue('email', { kind: 'system-email', ...msg })
}
