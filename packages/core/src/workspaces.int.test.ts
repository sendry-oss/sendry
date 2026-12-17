import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { closeDb, eq, getDb } from '@sendry/db'
import { auditLog } from '@sendry/db/schema'
import { closeQueues } from '@sendry/queue'
import { signUp } from '../../../test/helpers'
import { createAuth, type Auth } from './auth'
import { resolveContext } from './context'
import { SendryError } from './errors'
import { listMembers, listUserWorkspaces, getWorkspace, updateWorkspace } from './workspaces'

let auth: Auth

beforeAll(() => {
  auth = createAuth()
})
afterAll(async () => {
  await closeQueues()
  await closeDb()
})

describe('sign-up', () => {
  it('creates a personal workspace with the user as owner and makes it active', async () => {
    const a = await signUp(auth, 'Ada Lovelace')
    const workspaces = await listUserWorkspaces(a.userId)
    expect(workspaces).toHaveLength(1)
    expect(workspaces[0]).toMatchObject({ name: "Ada's workspace", role: 'owner' })

    const session = await auth.api.getSession({ headers: a.headers })
    expect(session?.session.activeOrganizationId).toBe(workspaces[0]!.id)
  })
})

describe('tenant isolation', () => {
  it('never lets a user act in a workspace they are not a member of', async () => {
    const a = await signUp(auth, 'Alice')
    const b = await signUp(auth, 'Bob')
    const [wsA] = await listUserWorkspaces(a.userId)
    const [wsB] = await listUserWorkspaces(b.userId)

    await expect(resolveContext(a.userId, wsB!.id)).rejects.toMatchObject({ code: 'forbidden' })
    await expect(resolveContext(b.userId, wsA!.id)).rejects.toBeInstanceOf(SendryError)

    const ctxA = await resolveContext(a.userId, wsA!.id)
    const members = await listMembers(ctxA)
    expect(members.map((m) => m.userId)).toEqual([a.userId])
    expect((await getWorkspace(ctxA)).id).toBe(wsA!.id)
  })

  it('cannot switch the active workspace to a foreign one through the auth API', async () => {
    const a = await signUp(auth, 'Carol')
    const b = await signUp(auth, 'Dan')
    const [wsB] = await listUserWorkspaces(b.userId)
    await expect(
      auth.api.setActiveOrganization({ headers: a.headers, body: { organizationId: wsB!.id } }),
    ).rejects.toThrow()
  })
})

describe('multiple workspaces and invitations', () => {
  it('creates a second workspace, invites a member, and enforces roles', async () => {
    const owner = await signUp(auth, 'Grace Hopper')
    const second = await auth.api.createOrganization({
      headers: owner.headers,
      body: { name: 'Acme Outbound', slug: `acme-${Date.now()}` },
    })
    expect(second?.id).toBeTruthy()
    expect(await listUserWorkspaces(owner.userId)).toHaveLength(2)

    const invitee = await signUp(auth, 'Linus')
    const invite = await auth.api.createInvitation({
      headers: owner.headers,
      body: { email: invitee.email, role: 'member', organizationId: second!.id },
    })
    await auth.api.acceptInvitation({ headers: invitee.headers, body: { invitationId: invite.id } })

    const ctxMember = await resolveContext(invitee.userId, second!.id)
    expect(ctxMember.role).toBe('member')
    await expect(updateWorkspace(ctxMember, { name: 'Hijacked' })).rejects.toMatchObject({
      code: 'forbidden',
    })

    const ctxOwner = await resolveContext(owner.userId, second!.id)
    expect((await listMembers(ctxOwner)).map((m) => m.email).sort()).toEqual(
      [owner.email, invitee.email].sort(),
    )
    const renamed = await updateWorkspace(ctxOwner, { name: 'Acme Sales' })
    expect(renamed.name).toBe('Acme Sales')

    const audits = await getDb().select().from(auditLog).where(eq(auditLog.workspaceId, second!.id))
    expect(audits.map((x) => x.action)).toContain('workspace.updated')
  })
})

describe('invite-only instances', () => {
  it('blocks uninvited sign-up when ALLOW_SIGNUP=false but lets invited people in', async () => {
    const owner = await signUp(auth, 'Owner Person')
    const [ws] = await listUserWorkspaces(owner.userId)
    const invitedEmail = `invited.${Date.now()}@example.test`
    await auth.api.createInvitation({
      headers: owner.headers,
      body: { email: invitedEmail, role: 'member', organizationId: ws!.id },
    })

    const { resetEnvCache } = await import('@sendry/config')
    process.env.ALLOW_SIGNUP = 'false'
    resetEnvCache()
    try {
      const closed = createAuth()
      await expect(
        closed.api.signUpEmail({
          body: {
            name: 'Stranger',
            email: `stranger.${Date.now()}@example.test`,
            password: 'correct-horse-battery',
          },
        }),
      ).rejects.toThrow(/invite-only/)

      const res = await closed.api.signUpEmail({
        body: { name: 'Invited', email: invitedEmail, password: 'correct-horse-battery' },
      })
      // Invited users get no personal workspace; they join through the invitation.
      expect(await listUserWorkspaces(res.user.id)).toHaveLength(0)
    } finally {
      process.env.ALLOW_SIGNUP = 'true'
      resetEnvCache()
    }
  })
})

describe('invitation security', () => {
  it('does not reveal invitations to someone who merely signs up with the invited email', async () => {
    const owner = await signUp(auth, 'Inviter Ines')
    const [ws] = await listUserWorkspaces(owner.userId)
    const victimEmail = `victim.${Date.now()}@example.test`
    await auth.api.createInvitation({
      headers: owner.headers,
      body: { email: victimEmail, role: 'admin', organizationId: ws!.id },
    })

    // An attacker registers the invited address (emails are not verified) ...
    const { headers: resHeaders } = await auth.api.signUpEmail({
      body: { name: 'Mallory', email: victimEmail, password: 'correct-horse-battery' },
      returnHeaders: true,
    })
    const cookie = resHeaders
      .getSetCookie()
      .map((c) => c.split(';')[0])
      .join('; ')

    // ... but cannot list the invitation to learn its id through the public auth API.
    const res = await auth.handler(
      new Request('http://localhost:3000/api/auth/organization/list-user-invitations', {
        headers: { cookie },
      }),
    )
    expect(res.status).toBe(404)
    expect(
      await listUserWorkspaces(
        (await auth.api.getSession({ headers: new Headers({ cookie }) }))!.user.id,
      ),
    ).toHaveLength(0)
  })
})

describe('role rules', () => {
  it('stops an admin from removing or demoting an owner', async () => {
    const owner = await signUp(auth, 'Olivia Owner')
    const admin = await signUp(auth, 'Adam Admin')
    const [ws] = await listUserWorkspaces(owner.userId)
    const invite = await auth.api.createInvitation({
      headers: owner.headers,
      body: { email: admin.email, role: 'admin', organizationId: ws!.id },
    })
    await auth.api.acceptInvitation({ headers: admin.headers, body: { invitationId: invite.id } })

    const ctx = await resolveContext(owner.userId, ws!.id)
    const ownerMember = (await listMembers(ctx)).find((m) => m.userId === owner.userId)!

    await expect(
      auth.api.updateMemberRole({
        headers: admin.headers,
        body: { memberId: ownerMember.id, role: 'member', organizationId: ws!.id },
      }),
    ).rejects.toThrow()
    await expect(
      auth.api.removeMember({
        headers: admin.headers,
        body: { memberIdOrEmail: ownerMember.id, organizationId: ws!.id },
      }),
    ).rejects.toThrow()

    const after = await listMembers(ctx)
    expect(after.find((m) => m.userId === owner.userId)?.role).toBe('owner')
  })

  it('stops a member from inviting people', async () => {
    const owner = await signUp(auth, 'Pat Owner')
    const member = await signUp(auth, 'Mo Member')
    const [ws] = await listUserWorkspaces(owner.userId)
    const invite = await auth.api.createInvitation({
      headers: owner.headers,
      body: { email: member.email, role: 'member', organizationId: ws!.id },
    })
    await auth.api.acceptInvitation({ headers: member.headers, body: { invitationId: invite.id } })
    await expect(
      auth.api.createInvitation({
        headers: member.headers,
        body: { email: `x.${Date.now()}@example.test`, role: 'admin', organizationId: ws!.id },
      }),
    ).rejects.toThrow()
  })
})
