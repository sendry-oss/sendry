import { randomBytes } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { createKeyring, decrypt, encrypt, needsReencrypt } from './crypto'

const k1 = randomBytes(32).toString('base64')
const k2 = randomBytes(32).toString('base64')

describe('crypto', () => {
  it('round-trips plaintext', () => {
    const ring = createKeyring(k1)
    const enc = encrypt(ring, 'smtp-password-ü')
    expect(enc).not.toContain('smtp-password')
    expect(decrypt(ring, enc)).toBe('smtp-password-ü')
  })

  it('uses a fresh IV every time', () => {
    const ring = createKeyring(k1)
    expect(encrypt(ring, 'x')).not.toBe(encrypt(ring, 'x'))
  })

  it('rejects tampered ciphertext', () => {
    const ring = createKeyring(k1)
    const parts = encrypt(ring, 'secret').split('.')
    parts[4] = Buffer.from('tampered').toString('base64url')
    expect(() => decrypt(ring, parts.join('.'))).toThrow()
  })

  it('binds additional authenticated data', () => {
    const ring = createKeyring(k1)
    const enc = encrypt(ring, 'secret', 'mailbox:1')
    expect(decrypt(ring, enc, 'mailbox:1')).toBe('secret')
    expect(() => decrypt(ring, enc, 'mailbox:2')).toThrow()
  })

  it('decrypts with a previous key after rotation and flags re-encryption', () => {
    const old = createKeyring(k1)
    const enc = encrypt(old, 'secret')
    const rotated = createKeyring(k2, [k1])
    expect(decrypt(rotated, enc)).toBe('secret')
    expect(needsReencrypt(rotated, enc)).toBe(true)
    expect(needsReencrypt(rotated, encrypt(rotated, 'secret'))).toBe(false)
  })

  it('fails clearly when the key is missing', () => {
    const enc = encrypt(createKeyring(k1), 'secret')
    expect(() => decrypt(createKeyring(k2), enc)).toThrow(/No encryption key/)
  })
})
