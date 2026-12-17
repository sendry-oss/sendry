import { randomUUID } from 'node:crypto'
import type { Auth } from '../packages/core/src/auth'

/** Sign a user up through Better Auth and return their id plus request headers carrying the session. */
export async function signUp(auth: Auth, name = 'Test User') {
  const email = `${name.toLowerCase().replace(/\s+/g, '.')}.${randomUUID().slice(0, 8)}@example.test`
  const { headers: resHeaders, response } = await auth.api.signUpEmail({
    body: { name, email, password: 'correct-horse-battery' },
    returnHeaders: true,
  })
  const cookie = resHeaders
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .join('; ')
  return { userId: response.user.id, email, headers: new Headers({ cookie }) }
}
