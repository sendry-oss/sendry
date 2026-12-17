import { createKeyring, decrypt, encrypt, env, type Keyring } from '@sendry/config'

let keyring: Keyring | undefined

function ring() {
  const e = env()
  keyring ??= createKeyring(e.ENCRYPTION_KEY, e.ENCRYPTION_KEYS_PREVIOUS)
  return keyring
}

/** Encrypts a secret bound to `context` (e.g. `mailbox:<id>`), so it can't be moved to another row. */
export function sealSecret(value: unknown, context: string): string {
  return encrypt(ring(), JSON.stringify(value), context)
}

export function openSecret<T>(payload: string, context: string): T {
  return JSON.parse(decrypt(ring(), payload, context)) as T
}
