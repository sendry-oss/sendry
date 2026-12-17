import { betterAuth, type BetterAuthOptions, type BetterAuthPlugin } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { APIError } from 'better-auth/api'
import { organization } from 'better-auth/plugins'
import { env } from '@sendry/config'
import { and, asc, count, eq, getDb, sql } from '@sendry/db'
import * as schema from '@sendry/db/schema'
import { queueSystemEmail } from '../mail'
import { slugify } from '../workspaces'

/**
 * Better Auth configured for Sendry. A Better Auth "organization" is a Sendry workspace; the
 * session's active organization is the workspace the user is working in.
 *
 * `extraPlugins` lets the web app add framework-specific plugins (Next.js cookies) without
 * this package depending on Next.
 */
export function createAuth(extraPlugins: BetterAuthPlugin[] = []) {
  const e = env()
  const db = getDb(e.DATABASE_URL)

  const options = {
    appName: 'Sendry',
    baseURL: e.APP_URL,
    secret: e.AUTH_SECRET,
    telemetry: { enabled: false },
    // Emails are not verified yet, so an invitation must never be discoverable by email alone:
    // the unguessable id in the invite link is the only way to accept one.
    disabledPaths: ['/organization/list-user-invitations'],
    database: drizzleAdapter(db, {
      provider: 'pg',
      schema: {
        user: schema.user,
        session: schema.session,
        account: schema.account,
        verification: schema.verification,
        workspace: schema.workspace,
        workspaceMember: schema.workspaceMember,
        invitation: schema.invitation,
      },
    }),
    advanced: {
      database: { generateId: 'uuid' },
      cookiePrefix: 'sendry',
    },
    session: {
      expiresIn: 60 * 60 * 24 * 30,
      updateAge: 60 * 60 * 24,
      cookieCache: { enabled: true, maxAge: 5 * 60 },
    },
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 8,
      maxPasswordLength: 128,
      autoSignIn: true,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, url }) => {
        await queueSystemEmail({
          to: user.email,
          subject: 'Reset your Sendry password',
          text: `Someone asked to reset the password for ${user.email}.\n\nReset it here (the link expires in 1 hour):\n${url}\n\nIf this wasn't you, ignore this email.`,
        })
      },
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            if (e.ALLOW_SIGNUP) return
            // Closed sign-up: allow the very first user (instance owner) and invited people.
            const [{ value: users } = { value: 0 }] = await db
              .select({ value: count() })
              .from(schema.user)
            if (users === 0) return
            const [invite] = await db
              .select({ id: schema.invitation.id })
              .from(schema.invitation)
              .where(
                and(
                  eq(schema.invitation.email, user.email.toLowerCase()),
                  eq(schema.invitation.status, 'pending'),
                ),
              )
              .limit(1)
            if (!invite) {
              throw new APIError('FORBIDDEN', {
                message: 'Sign-up is invite-only on this instance',
              })
            }
          },
        },
      },
      session: {
        create: {
          before: async (session) => {
            // Start every session in the user's first workspace, creating a personal one for
            // brand-new users. (User "after" hooks run once the sign-up transaction commits, which
            // is after this session is created, so the workspace is ensured here instead.)
            const workspaceId = await ensureWorkspaceForUser(db, session.userId)
            return { data: { ...session, activeOrganizationId: workspaceId } }
          },
        },
      },
    },
    plugins: [
      organization({
        creatorRole: 'owner',
        organizationLimit: 50,
        membershipLimit: 500,
        invitationExpiresIn: 60 * 60 * 24 * 7,
        cancelPendingInvitationsOnReInvite: true,
        requireEmailVerificationOnInvitation: false,
        schema: {
          organization: { modelName: 'workspace' },
          member: { modelName: 'workspaceMember', fields: { organizationId: 'workspaceId' } },
          invitation: { fields: { organizationId: 'workspaceId' } },
          session: { fields: { activeOrganizationId: 'activeWorkspaceId' } },
        },
        sendInvitationEmail: async ({ id, email, organization: ws, inviter }) => {
          await queueSystemEmail({
            to: email,
            subject: `${inviter.user.name} invited you to ${ws.name} on Sendry`,
            text: `${inviter.user.name} (${inviter.user.email}) invited you to join the ${ws.name} workspace on Sendry.\n\nAccept the invitation:\n${e.APP_URL}/invite/${id}\n\nThe invitation expires in 7 days.`,
          })
        },
      }),
      ...extraPlugins,
    ],
  } satisfies BetterAuthOptions

  return betterAuth(options)
}

export type Auth = ReturnType<typeof createAuth>

type Db = ReturnType<typeof getDb>

/**
 * Return the user's first workspace id. Users with no workspace and no pending invitation get a
 * personal workspace. A per-user advisory lock stops parallel sign-ins creating two.
 */
export async function ensureWorkspaceForUser(db: Db, userId: string): Promise<string | null> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${'ensure-ws:' + userId}))`)
    const [first] = await tx
      .select({ id: schema.workspaceMember.workspaceId })
      .from(schema.workspaceMember)
      .where(eq(schema.workspaceMember.userId, userId))
      .orderBy(asc(schema.workspaceMember.createdAt))
      .limit(1)
    if (first) return first.id

    const [u] = await tx
      .select({ name: schema.user.name, email: schema.user.email })
      .from(schema.user)
      .where(eq(schema.user.id, userId))
      .limit(1)
    if (!u) return null
    const [invite] = await tx
      .select({ id: schema.invitation.id })
      .from(schema.invitation)
      .where(
        and(
          eq(schema.invitation.email, u.email.toLowerCase()),
          eq(schema.invitation.status, 'pending'),
        ),
      )
      .limit(1)
    // Invited users land on the invitation page and join that workspace instead.
    if (invite) return null

    const name = `${u.name.split(' ')[0] || 'My'}'s workspace`
    const [ws] = await tx
      .insert(schema.workspace)
      .values({ name, slug: slugify(name) })
      .returning({ id: schema.workspace.id })
    await tx.insert(schema.workspaceMember).values({ workspaceId: ws!.id, userId, role: 'owner' })
    return ws!.id
  })
}
