import { describe, expect, it } from 'vitest'
import { createKeys, newRecoveryKey, open, seal, unlock, WrongSecret } from './crypto'

const bytes = (s: string) => new TextEncoder().encode(s)
const text = (b: Uint8Array) => new TextDecoder().decode(b)

describe('recovery key', () => {
  it('is six groups of four unambiguous characters', () => {
    expect(newRecoveryKey()).toMatch(/^([0-9A-HJKMNP-TV-Z]{4}-){5}[0-9A-HJKMNP-TV-Z]{4}$/)
  })
  it('is different every time', () => {
    expect(newRecoveryKey()).not.toBe(newRecoveryKey())
  })
})

describe('vault keys', () => {
  it('unlocks with the password and opens what was sealed at creation', async () => {
    const { vaultKey, bundle } = await createKeys('steel cupboard 42', newRecoveryKey())
    const sealed = await seal(vaultKey, bytes('Locker 214, Deccan branch'))
    const again = await unlock(bundle, 'steel cupboard 42', 'password')
    expect(text(await open(again, sealed))).toBe('Locker 214, Deccan branch')
  })
  it('unlocks with the recovery key however it is typed', async () => {
    const rk = newRecoveryKey()
    const { vaultKey, bundle } = await createKeys('steel cupboard 42', rk)
    const sealed = await seal(vaultKey, bytes('deed'))
    const again = await unlock(bundle, ' ' + rk.toLowerCase().replaceAll('-', ' '), 'recovery')
    expect(text(await open(again, sealed))).toBe('deed')
  })
  it('rejects a wrong password', async () => {
    const { bundle } = await createKeys('steel cupboard 42', newRecoveryKey())
    await expect(unlock(bundle, 'steel cupboard 43', 'password')).rejects.toBeInstanceOf(WrongSecret)
  })
  it('keeps the password and recovery key out of what the server stores', async () => {
    const rk = newRecoveryKey()
    const { bundle } = await createKeys('steel cupboard 42', rk)
    const stored = JSON.stringify(bundle)
    expect(stored).not.toContain('steel cupboard 42')
    expect(stored).not.toContain(rk)
    expect(JSON.parse(stored)).toEqual(bundle) // survives the trip to the server and back
  })
  it('will not hand out the raw vault key', async () => {
    const { vaultKey } = await createKeys('steel cupboard 42', newRecoveryKey())
    await expect(crypto.subtle.exportKey('raw', vaultKey)).rejects.toThrow()
  })
})

describe('sealing', () => {
  it('hides the content and never produces the same bytes twice', async () => {
    const { vaultKey } = await createKeys('steel cupboard 42', newRecoveryKey())
    const a = await seal(vaultKey, bytes('PAN ABCDE1234F')), b = await seal(vaultKey, bytes('PAN ABCDE1234F'))
    expect(text(a)).not.toContain('ABCDE1234F')
    expect(Array.from(a)).not.toEqual(Array.from(b))
  })
  it('refuses content that was changed after sealing', async () => {
    const { vaultKey } = await createKeys('steel cupboard 42', newRecoveryKey())
    const sealed = await seal(vaultKey, bytes('amount 75000'))
    sealed[sealed.length - 1] ^= 1
    await expect(open(vaultKey, sealed)).rejects.toThrow()
  })
})
