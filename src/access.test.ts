import { describe, expect, it } from 'vitest'
import { accessChange } from './vault'

describe('giving one file to several members', () => {
  const only = { who: 'me', members: [] as string[] } as const, two = { who: 'after', members: ['a', 'b'] } as const
  it('starts as Now when only you had the file', () => expect(accessChange(only, ['a', 'b'])).toEqual({ who: 'now', ids: ['a', 'b'] }))
  it('keeps the time the file already has when a person is added', () => expect(accessChange(two, ['a', 'b', 'c'])).toEqual({ who: 'after', ids: ['a', 'b', 'c'] }))
  it('goes back to only you when nobody is left', () => expect(accessChange(two, [])).toEqual({ who: 'me', ids: [] }))
  it('is no change when the same people are picked again, in any order', () => {
    expect(accessChange(two, ['b', 'a'])).toBeUndefined()
    expect(accessChange(only, [])).toBeUndefined()
  })
  it('sees a new time as a change', () => expect(accessChange(two, ['a', 'b'], 'now')).toEqual({ who: 'now', ids: ['a', 'b'] }))
})
