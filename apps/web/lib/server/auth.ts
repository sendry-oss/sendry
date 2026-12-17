import 'server-only'
import { nextCookies } from 'better-auth/next-js'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { createAuth, type Auth } from '@sendry/core/auth'
import { resolveContext, SendryError, type Ctx } from '@sendry/core'

const g = globalThis as unknown as { __sendryAuth?: Auth }

/** Lazily built so `next build` never needs runtime secrets. */
export function getAuth(): Auth {
  g.__sendryAuth ??= createAuth([nextCookies()])
  return g.__sendryAuth
}

export async function getSession() {
  // Read request headers first: during prerendering this suspends before anything touches
  // runtime config, so `next build` works without secrets (as in the Docker image build).
  const requestHeaders = await headers()
  return getAuth().api.getSession({ headers: requestHeaders })
}

/** The signed-in user, or a redirect to sign-in. */
export async function requireSession() {
  const session = await getSession()
  if (!session) redirect('/sign-in')
  return session
}

export type AppContext = {
  ctx: Ctx
  user: { id: string; name: string; email: string; image?: string | null }
}

/**
 * Data access layer entry point for every authenticated page and server action: verifies the
 * session and workspace membership, and returns the tenant context services require.
 */
export async function requireContext(): Promise<AppContext> {
  const session = await requireSession()
  const workspaceId = session.session.activeOrganizationId
  if (!workspaceId) redirect('/onboarding')
  try {
    const ctx = await resolveContext(session.user.id, workspaceId)
    return { ctx, user: session.user }
  } catch (err) {
    // Membership was removed while the session pointed at the workspace.
    if (err instanceof SendryError && err.code === 'forbidden') redirect('/onboarding')
    throw err
  }
}
