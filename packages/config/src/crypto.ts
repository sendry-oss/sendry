import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto'

/**
 * Authenticated encryption for secrets at rest (SMTP passwords, OAuth tokens, AI keys).
 *
 * Format: `v1.<keyId>.<iv>.<tag>.<ciphertext>` (base64url parts). The key id is derived from the
 * key itself, so rotating keys needs no bookkeeping: put the old key in the previous-keys list,
 * the new one becomes active, and values re-encrypt lazily on their next write.
 */

const VERSION = 'v1'
const ALGO = 'aes-256-gcm'

export type Keyring = { active: Buffer; all: Map<string, Buffer> }

export function keyId(key: Buffer): string {
  return createHash('sha256').update(key).digest('hex').slice(0, 8)
}

export function createKeyring(activeBase64: string, previousBase64: string[] = []): Keyring {
  const active = Buffer.from(activeBase64, 'base64')
  if (active.length !== 32) throw new Error('Encryption key must be 32 bytes')
  const all = new Map<string, Buffer>([[keyId(active), active]])
  for (const k of previousBase64) {
    const buf = Buffer.from(k, 'base64')
    if (buf.length !== 32) throw new Error('Previous encryption key must be 32 bytes')
    all.set(keyId(buf), buf)
  }
  return { active, all }
}

export function encrypt(keyring: Keyring, plaintext: string, aad?: string): string {
  const iv = randomBytes(12)
  const cipher = createCipheriv(ALGO, keyring.active, iv)
  if (aad) cipher.setAAD(Buffer.from(aad))
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return [VERSION, keyId(keyring.active), b64(iv), b64(tag), b64(ciphertext)].join('.')
}

export function decrypt(keyring: Keyring, payload: string, aad?: string): string {
  const parts = payload.split('.')
  if (parts.length !== 5 || parts[0] !== VERSION) throw new Error('Unrecognized encrypted payload')
  const [, id, iv, tag, ciphertext] = parts as [string, string, string, string, string]
  const key = keyring.all.get(id)
  if (!key) throw new Error(`No encryption key available for key id ${id}`)
  const decipher = createDecipheriv(ALGO, key, unb64(iv))
  if (aad) decipher.setAAD(Buffer.from(aad))
  decipher.setAuthTag(unb64(tag))
  return Buffer.concat([decipher.update(unb64(ciphertext)), decipher.final()]).toString('utf8')
}

/** True when the payload was encrypted with a key other than the active one. */
export function needsReencrypt(keyring: Keyring, payload: string): boolean {
  return payload.split('.')[1] !== keyId(keyring.active)
}

/** SHA-256 hex digest, used for API key and token storage. */
export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a)
  const bb = Buffer.from(b)
  return ab.length === bb.length && timingSafeEqual(ab, bb)
}

/** URL-safe random token with the given number of random bytes. */
export function randomToken(bytes = 32): string {
  return b64(randomBytes(bytes))
}

function b64(buf: Buffer) {
  return buf.toString('base64url')
}
function unb64(s: string) {
  return Buffer.from(s, 'base64url')
}
