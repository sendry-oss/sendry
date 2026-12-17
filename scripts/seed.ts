/**
 * Local development seed. Creates demo users through Better Auth so passwords hash correctly.
 * Never run against production: it refuses unless NODE_ENV is development or test.
 *
 *   pnpm db:seed
 *
 * Demo accounts (password for all: sendry-demo-password):
 *   admin@sendry.test   owner of "Acme Outbound", listed in ADMIN_EMAILS for the queue dashboard
 *   member@sendry.test  member of "Acme Outbound"
 */
export const DEMO_PASSWORD = 'sendry-demo-password'

async function main() {
  if (!['development', 'test', undefined].includes(process.env.NODE_ENV)) {
    throw new Error('Refusing to seed outside development')
  }
  const { createAuth } = await import('@sendry/core/auth')
  const { closeDb } = await import('@sendry/db')
  const { closeQueues } = await import('@sendry/queue')
  const auth = createAuth()

  const signUp = async (name: string, email: string) => {
    try {
      const { headers, response } = await auth.api.signUpEmail({
        body: { name, email, password: DEMO_PASSWORD },
        returnHeaders: true,
      })
      const cookie = headers
        .getSetCookie()
        .map((c) => c.split(';')[0])
        .join('; ')
      return { id: response.user.id, headers: new Headers({ cookie }), created: true }
    } catch {
      const { headers, response } = await auth.api.signInEmail({
        body: { email, password: DEMO_PASSWORD },
        returnHeaders: true,
      })
      const cookie = headers
        .getSetCookie()
        .map((c) => c.split(';')[0])
        .join('; ')
      return { id: response.user.id, headers: new Headers({ cookie }), created: false }
    }
  }

  const admin = await signUp('Ada Admin', 'admin@sendry.test')
  const member = await signUp('Max Member', 'member@sendry.test')
  if (admin.created) {
    const ws = await auth.api.createOrganization({
      headers: admin.headers,
      body: { name: 'Acme Outbound', slug: `acme-outbound-${Date.now().toString(36)}` },
    })
    const invite = await auth.api.createInvitation({
      headers: admin.headers,
      body: { email: 'member@sendry.test', role: 'member', organizationId: ws!.id },
    })
    await auth.api.acceptInvitation({ headers: member.headers, body: { invitationId: invite.id } })
  }
  console.log('Seeded demo users (password: %s)', DEMO_PASSWORD)
  await closeQueues()
  await closeDb()
}

main().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
