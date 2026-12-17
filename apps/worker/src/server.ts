import { createBullBoard } from '@bull-board/api'
import { BullMQAdapter } from '@bull-board/api/bullMQAdapter'
import { HonoAdapter } from '@bull-board/hono'
import { serveStatic } from '@hono/node-server/serve-static'
import { Hono } from 'hono'
import { env } from '@sendry/config'
import { createAuth } from '@sendry/core/auth'
import { getDb, sql } from '@sendry/db'
import { getQueue, getRedis, QUEUE_NAMES } from '@sendry/queue'

const BOARD_PATH = '/admin/queues'

/**
 * Small HTTP server inside the worker: a health endpoint for Docker and the Bull Board queue
 * dashboard. The dashboard is restricted to signed-in users listed in ADMIN_EMAILS; it reads
 * the same session cookie as the web app, so put both behind one host (see docs/self-hosting).
 */
export function createServer() {
  const app = new Hono()
  const auth = createAuth()

  app.get('/health', async (c) => {
    const checks: Record<string, string> = {}
    try {
      await getDb().execute(sql`select 1`)
      checks.database = 'ok'
    } catch {
      checks.database = 'error'
    }
    try {
      await getRedis().ping()
      checks.redis = 'ok'
    } catch {
      checks.redis = 'error'
    }
    const ok = Object.values(checks).every((v) => v === 'ok')
    return c.json({ status: ok ? 'ok' : 'degraded', checks }, ok ? 200 : 503)
  })

  app.use(`${BOARD_PATH}/*`, async (c, next) => {
    const session = await auth.api.getSession({ headers: c.req.raw.headers })
    if (!session)
      return c.redirect(`${env().APP_URL}/sign-in?next=${encodeURIComponent(BOARD_PATH)}`)
    if (!env().ADMIN_EMAILS.includes(session.user.email.toLowerCase())) {
      return c.text('Forbidden: add your email to ADMIN_EMAILS to view queues.', 403)
    }
    await next()
  })

  const serverAdapter = new HonoAdapter(serveStatic)
  createBullBoard({
    queues: QUEUE_NAMES.map((name) => new BullMQAdapter(getQueue(name))),
    serverAdapter,
    options: { uiConfig: { boardTitle: 'Sendry queues' } },
  })
  serverAdapter.setBasePath(BOARD_PATH)
  app.route(BOARD_PATH, serverAdapter.registerPlugin())

  return app
}
