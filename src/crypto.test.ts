import { describe, expect, it } from 'vitest'
import { fromBase64, toBase64 } from './crypto'
import { changePassword } from './crypto'
import { createKeys, newItemKey, newRecoveryKey, open, openSharedKey, seal, shareItemKey, unlock, unwrapItemKey, wrapItemKey, WrongSecret } from './crypto'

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
    const again = (await unlock(bundle, 'steel cupboard 42', 'password')).vaultKey
    expect(text(await open(again, sealed))).toBe('Locker 214, Deccan branch')
  })
  it('unlocks with the recovery key however it is typed', async () => {
    const rk = newRecoveryKey()
    const { vaultKey, bundle } = await createKeys('steel cupboard 42', rk)
    const sealed = await seal(vaultKey, bytes('deed'))
    const again = (await unlock(bundle, ' ' + rk.toLowerCase().replaceAll('-', ' '), 'recovery')).vaultKey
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

describe('item keys', () => {
  it('an item sealed with its own key opens again after signing in on another day', async () => {
    const owner = await createKeys('steel cupboard 42', newRecoveryKey())
    const itemKey = await newItemKey()
    const sealed = await seal(itemKey, bytes('Flat sale deed'))
    const stored = await wrapItemKey(owner.vaultKey, itemKey)

    const later = await unlock(JSON.parse(JSON.stringify(owner.bundle)), 'steel cupboard 42', 'password')
    expect(text(await open(await unwrapItemKey(later.vaultKey, stored), sealed))).toBe('Flat sale deed')
  })

  it('a family member the owner chose can open the item, and nobody else can', async () => {
    const owner = await createKeys('owner password', newRecoveryKey())
    const sunita = await createKeys('sunita password', newRecoveryKey())
    const stranger = await createKeys('stranger password', newRecoveryKey())
    const itemKey = await newItemKey()
    const sealed = await seal(itemKey, bytes('Locker 214'))

    const share = await shareItemKey(itemKey, sunita.bundle.identity.publicKey)

    expect(share).not.toContain('Locker')
    const sunitaLater = await unlock(sunita.bundle, 'sunita password', 'password')
    expect(text(await open(await openSharedKey(sunitaLater.privateKey, share), sealed))).toBe('Locker 214')
    await expect(openSharedKey(stranger.privateKey, share)).rejects.toThrow()
    expect(owner.bundle.identity.publicKey).not.toEqual(sunita.bundle.identity.publicKey)
  })

  it('stores only the public half of the identity key in the open', async () => {
    const { bundle } = await createKeys('steel cupboard 42', newRecoveryKey())
    expect(bundle.identity.publicKey.d).toBeUndefined()
    expect(bundle.identity.publicKey.x).toBeTruthy()
  })
})

describe('upload encoding', () => {
  it('encodes a 3 MB file and gets the same bytes back', () => {
    const big = new Uint8Array(3_000_000).map((_, i) => i % 251)
    const back = fromBase64(toBase64(big))
    expect(back.length).toBe(big.length)
    expect(Array.from(back.slice(2_999_000))).toEqual(Array.from(big.slice(2_999_000)))
  })
})

describe('changing the password', () => {
  it('the new password opens the same vault, the old one stops working, the recovery key still works', async () => {
    const rk = newRecoveryKey()
    const { vaultKey, bundle } = await createKeys('old password 1', rk)
    const sealed = await seal(vaultKey, bytes('Locker 214'))

    const next = await changePassword(bundle, 'old password 1', 'password', 'new password 2')

    expect(text(await open((await unlock(next, 'new password 2', 'password')).vaultKey, sealed))).toBe('Locker 214')
    await expect(unlock(next, 'old password 1', 'password')).rejects.toBeInstanceOf(WrongSecret)
    expect(text(await open((await unlock(next, rk, 'recovery')).vaultKey, sealed))).toBe('Locker 214')
    expect(next.identity).toEqual(bundle.identity)
  })

  it('refuses when the current password is wrong', async () => {
    const { bundle } = await createKeys('old password 1', newRecoveryKey())
    await expect(changePassword(bundle, 'not it', 'password', 'new password 2')).rejects.toBeInstanceOf(WrongSecret)
  })
})
