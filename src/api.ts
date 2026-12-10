import type { KeyBundle } from './crypto'

// The session lives in memory only: closing or reloading the page signs the owner out and forgets the vault key.
let token = ''
export const session: { vaultKey?: CryptoKey } = {}

export class ApiError extends Error {
  constructor(public status: number, message: string, public triesLeft?: number) { super(message) }
}
const UNREACHABLE = 'Cannot reach Vault. Check your connection and try again.'

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let r: Response
  try {
    r = await fetch('/api' + path, {
      method,
      headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: 'Bearer ' + token } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    })
  } catch { throw new ApiError(0, UNREACHABLE) }
  if (r.status === 204) return undefined as T
  const data = await r.json().catch(() => null)
  if (!r.ok) {
    throw new ApiError(r.status, data?.error ?? data?.detail ?? (r.status === 401 ? 'Your session has ended. Sign in again.' : r.status >= 500 ? UNREACHABLE : 'Something went wrong. Try again.'), data?.triesLeft)
  }
  return data as T
}

export const requestCode = (phone: string) => call<{ devCode?: string }>('POST', '/auth/otp', { phone })
export const verifyCode = async (phone: string, code: string) => {
  const d = await call<{ token: string; isNew: boolean; hasKeys: boolean }>('POST', '/auth/verify', { phone, code })
  token = d.token
  return d
}
export const putKeys = (bundle: KeyBundle) => call<void>('PUT', '/me/keys', bundle)
export const getKeys = () => call<KeyBundle>('GET', '/me/keys')
