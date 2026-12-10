// Vault encryption. Runs on the owner's device; the server only ever stores the KeyBundle and sealed bytes.
//
// One random vault key encrypts every sealed item. That key is wrapped twice: once by a key derived from the
// password, once by a key derived from the recovery key. Either one unlocks it; neither leaves the device.

const ITERATIONS = 600_000 // ponytail: PBKDF2-SHA256 at the OWASP floor, because WebCrypto has it built in. Move to Argon2id when a vetted build ships for web and React Native.
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ' // Crockford base32: no I, L, O or U to misread on paper

export type Wrapped = { salt: string; iv: string; key: string }
export type KeyBundle = { v: 1; iterations: number; password: Wrapped; recovery: Wrapped }
export class WrongSecret extends Error {}

const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b))
const unb64 = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0))
const random = (n: number) => crypto.getRandomValues(new Uint8Array(n))
const normalize = (recoveryKey: string) => recoveryKey.toUpperCase().replace(/[^0-9A-Z]/g, '')

export function newRecoveryKey(): string {
  // 24 characters x 5 bits = 120 bits. 256 is a multiple of 32, so the low 5 bits of a random byte are uniform.
  const chars = Array.from(random(24), b => ALPHABET[b & 31]).join('')
  return chars.match(/.{4}/g)!.join('-')
}

async function wrappingKey(secret: string, salt: BufferSource, iterations: number) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, base, { name: 'AES-GCM', length: 256 }, false, ['wrapKey', 'unwrapKey'])
}

async function wrap(vaultKey: CryptoKey, secret: string): Promise<Wrapped> {
  const salt = random(16), iv = random(12)
  const key = await crypto.subtle.wrapKey('raw', vaultKey, await wrappingKey(secret, salt, ITERATIONS), { name: 'AES-GCM', iv })
  return { salt: b64(salt), iv: b64(iv), key: b64(new Uint8Array(key)) }
}

export async function unlock(bundle: KeyBundle, secret: string, using: 'password' | 'recovery'): Promise<CryptoKey> {
  const w = bundle[using]
  const kek = await wrappingKey(using === 'recovery' ? normalize(secret) : secret, unb64(w.salt), bundle.iterations)
  try {
    return await crypto.subtle.unwrapKey('raw', unb64(w.key), kek, { name: 'AES-GCM', iv: unb64(w.iv) }, 'AES-GCM', false, ['encrypt', 'decrypt'])
  } catch {
    throw new WrongSecret()
  }
}

export async function createKeys(password: string, recoveryKey: string): Promise<{ vaultKey: CryptoKey; bundle: KeyBundle }> {
  const raw = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt'])
  const bundle: KeyBundle = { v: 1, iterations: ITERATIONS, password: await wrap(raw, password), recovery: await wrap(raw, normalize(recoveryKey)) }
  // Hand back a copy that cannot be exported, so nothing later in the app can leak the raw key.
  const vaultKey = await crypto.subtle.importKey('raw', await crypto.subtle.exportKey('raw', raw), 'AES-GCM', false, ['encrypt', 'decrypt'])
  return { vaultKey, bundle }
}

export async function seal(vaultKey: CryptoKey, content: Uint8Array): Promise<Uint8Array> {
  const iv = random(12)
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, vaultKey, content as BufferSource))
  const out = new Uint8Array(12 + sealed.length)
  out.set(iv)
  out.set(sealed, 12)
  return out
}

export async function open(vaultKey: CryptoKey, sealed: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: sealed.slice(0, 12) }, vaultKey, sealed.slice(12) as BufferSource))
}
