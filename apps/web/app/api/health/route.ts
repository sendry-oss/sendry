import { connection } from 'next/server'
import { getDb, sql } from '@sendry/db'
import { getRedis } from '@sendry/queue'

/** Liveness and dependency check for load balancers and Docker healthchecks. */
export async function GET() {
  await connection()
  const checks: Record<string, 'ok' | 'error'> = {}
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
  return Response.json({ status: ok ? 'ok' : 'degraded', checks }, { status: ok ? 200 : 503 })
}
