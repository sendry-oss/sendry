import { createHmac } from 'node:crypto'
import { env } from '@sendry/config'
import { safeEqual } from '@sendry/config'

/**
 * Signed, non-enumerable tokens for public links (unsubscribe). The payload is the message id;
 * the signature is an HMAC derived from AUTH_SECRET with a purpose label.
 */
function sign(purpose: string, payload: string) {
  return createHmac('sha256', env().AUTH_SECRET)
    .update(`${purpose}:${payload}`)
    .digest('base64url')
    .slice(0, 22)
}

export function unsubscribeToken(messageId: string) {
  return `${messageId}.${sign('unsubscribe', messageId)}`
}

/** Returns the message id, or null if the token is malformed or forged. */
export function verifyUnsubscribeToken(token: string): string | null {
  const [id, sig] = token.split('.')
  if (!id || !sig || !/^[0-9a-f-]{36}$/i.test(id)) return null
  return safeEqual(sig, sign('unsubscribe', id)) ? id : null
}

export function unsubscribeUrl(messageId: string) {
  return `${env().APP_URL.replace(/\/$/, '')}/u/${unsubscribeToken(messageId)}`
}
