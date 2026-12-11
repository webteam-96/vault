// Vault encryption. Runs on the owner's device; the server only ever stores the KeyBundle and sealed bytes.
//
// One random vault key encrypts every sealed item. That key is wrapped twice: once by a key derived from the
// password, once by a key derived from the recovery key. Either one unlocks it; neither leaves the device.

const ITERATIONS = 600_000 // ponytail: PBKDF2-SHA256 at the OWASP floor, because WebCrypto has it built in. Move to Argon2id when a vetted build ships for web and React Native.
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ' // Crockford base32: no I, L, O or U to misread on paper

export type Wrapped = { salt: string; iv: string; key: string }
export type KeyBundle = {
  v: 1; iterations: number; password: Wrapped; recovery: Wrapped
  // The owner's identity: family members' devices use the public half to receive item keys.
  identity: { publicKey: JsonWebKey; privateKey: string }
}
export type Keys = { vaultKey: CryptoKey; privateKey: CryptoKey }
export class WrongSecret extends Error {}

const b64 = (b: Uint8Array) => {
  let s = '' // in chunks: spreading a photo-sized array into one call overflows the stack
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000))
  return btoa(s)
}
export const toBase64 = b64, fromBase64 = (s: string) => unb64(s)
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

const GCM = 'AES-GCM', VAULT_USES: KeyUsage[] = ['encrypt', 'decrypt', 'wrapKey', 'unwrapKey'], ECDH = { name: 'ECDH', namedCurve: 'P-256' }
const pack = (iv: Uint8Array, data: ArrayBuffer) => { const out = new Uint8Array(12 + data.byteLength); out.set(iv); out.set(new Uint8Array(data), 12); return b64(out) }
const unpack = (s: string) => { const b = unb64(s); return { iv: b.slice(0, 12), data: b.slice(12) } }

export async function unlock(bundle: KeyBundle, secret: string, using: 'password' | 'recovery'): Promise<Keys> {
  const w = bundle[using]
  const kek = await wrappingKey(using === 'recovery' ? normalize(secret) : secret, unb64(w.salt), bundle.iterations)
  let vaultKey: CryptoKey
  try {
    vaultKey = await crypto.subtle.unwrapKey('raw', unb64(w.key), kek, { name: GCM, iv: unb64(w.iv) }, GCM, false, VAULT_USES)
  } catch {
    throw new WrongSecret()
  }
  const p = unpack(bundle.identity.privateKey)
  const privateKey = await crypto.subtle.unwrapKey('pkcs8', p.data, vaultKey, { name: GCM, iv: p.iv }, ECDH, false, ['deriveBits'])
  return { vaultKey, privateKey }
}

export async function createKeys(password: string, recoveryKey: string): Promise<Keys & { bundle: KeyBundle }> {
  const raw = await crypto.subtle.generateKey({ name: GCM, length: 256 }, true, VAULT_USES)
  const pair = await crypto.subtle.generateKey(ECDH, true, ['deriveBits'])
  const iv = random(12)
  const bundle: KeyBundle = {
    v: 1, iterations: ITERATIONS, password: await wrap(raw, password), recovery: await wrap(raw, normalize(recoveryKey)),
    identity: {
      publicKey: await crypto.subtle.exportKey('jwk', pair.publicKey),
      privateKey: pack(iv, await crypto.subtle.wrapKey('pkcs8', pair.privateKey, raw, { name: GCM, iv })),
    },
  }
  // Hand back copies that cannot be exported, so nothing later in the app can leak the raw keys.
  const vaultKey = await crypto.subtle.importKey('raw', await crypto.subtle.exportKey('raw', raw), GCM, false, VAULT_USES)
  const privateKey = await crypto.subtle.importKey('pkcs8', await crypto.subtle.exportKey('pkcs8', pair.privateKey), ECDH, false, ['deriveBits'])
  return { vaultKey, privateKey, bundle }
}

/** Proves the current password (or recovery key) by unlocking with it, then wraps the same vault key under the new password. */
export async function changePassword(bundle: KeyBundle, secret: string, using: 'password' | 'recovery', newPassword: string): Promise<KeyBundle> {
  const w = bundle[using]
  const kek = await wrappingKey(using === 'recovery' ? normalize(secret) : secret, unb64(w.salt), bundle.iterations)
  let raw: CryptoKey
  try {
    raw = await crypto.subtle.unwrapKey('raw', unb64(w.key), kek, { name: GCM, iv: unb64(w.iv) }, GCM, true, VAULT_USES)
  } catch {
    throw new WrongSecret()
  }
  return { ...bundle, password: await wrap(raw, newPassword) }
}

// Every sealed item has its own key. The owner's vault key wraps it; a copy can be wrapped for each chosen family member.
export const newItemKey = () => crypto.subtle.generateKey({ name: GCM, length: 256 }, true, ['encrypt', 'decrypt'])

export async function wrapItemKey(vaultKey: CryptoKey, itemKey: CryptoKey): Promise<string> {
  const iv = random(12)
  return pack(iv, await crypto.subtle.wrapKey('raw', itemKey, vaultKey, { name: GCM, iv }))
}

export async function unwrapItemKey(vaultKey: CryptoKey, wrapped: string): Promise<CryptoKey> {
  const p = unpack(wrapped)
  return crypto.subtle.unwrapKey('raw', p.data, vaultKey, { name: GCM, iv: p.iv }, GCM, true, ['encrypt', 'decrypt'])
}

// ECDH with a one-time key pair, then HKDF, gives a wrapping key only the member's private key can rebuild.
async function sharedKek(privateKey: CryptoKey, publicJwk: JsonWebKey) {
  const pub = await crypto.subtle.importKey('jwk', publicJwk, ECDH, false, [])
  const bits = await crypto.subtle.deriveBits({ name: 'ECDH', public: pub }, privateKey, 256)
  const base = await crypto.subtle.importKey('raw', bits, 'HKDF', false, ['deriveKey'])
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: new TextEncoder().encode('vault item share v1') }, base, { name: GCM, length: 256 }, false, ['wrapKey', 'unwrapKey'])
}

export async function shareItemKey(itemKey: CryptoKey, memberPublicKey: JsonWebKey): Promise<string> {
  const once = await crypto.subtle.generateKey(ECDH, true, ['deriveBits'])
  const iv = random(12)
  const key = pack(iv, await crypto.subtle.wrapKey('raw', itemKey, await sharedKek(once.privateKey, memberPublicKey), { name: GCM, iv }))
  return JSON.stringify({ epk: await crypto.subtle.exportKey('jwk', once.publicKey), key })
}

export async function openSharedKey(privateKey: CryptoKey, share: string): Promise<CryptoKey> {
  const { epk, key } = JSON.parse(share) as { epk: JsonWebKey; key: string }
  const p = unpack(key)
  return crypto.subtle.unwrapKey('raw', p.data, await sharedKek(privateKey, epk), { name: GCM, iv: p.iv }, GCM, true, ['encrypt', 'decrypt'])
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
