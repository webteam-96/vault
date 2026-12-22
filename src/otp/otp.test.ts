import { expect, test } from 'vitest'
import { FAILED, reducer, start, type Action, type State } from './OtpVerification'

const play = (s: State, ...a: Action[]) => a.reduce(reducer, s)
const full = () => play(start(6, 30), { type: 'fill', from: 0, text: '123456' })
const wrong = (attemptsLeft: number): Action => ({ type: 'result', r: { ok: false, attemptsLeft } })

test('only a complete code is sent, and only once', () => {
  expect(play(start(6, 30), { type: 'type', i: 0, d: '1' }, { type: 'submit' }).phase).toBe('idle')
  const s = play(full(), { type: 'submit' })
  expect(s.phase).toBe('verifying')
  expect(reducer(s, { type: 'submit' })).toBe(s)
  expect(reducer(s, { type: 'type', i: 0, d: '9' })).toBe(s)
})
test('a wrong code clears the slots, and its message stays until typing starts', () => {
  const s = play(full(), { type: 'submit' }, wrong(2), { type: 'step', step: 2 }, { type: 'reset' })
  expect(s).toMatchObject({ phase: 'idle', retry: true, digits: ['', '', '', '', '', ''], alert: "That code didn't match · 2\u00a0attempts\u00a0left" })
  expect(reducer(s, { type: 'type', i: 0, d: '4' }).alert).toBe('')
})
test('no attempts left locks the card until a new code is sent', () => {
  const s = play(full(), { type: 'submit' }, wrong(0), { type: 'step', step: 2 }, { type: 'reset' })
  expect(s.phase).toBe('locked')
  expect(reducer(s, { type: 'type', i: 0, d: '4' })).toBe(s)
  expect(reducer(s, { type: 'resent', wait: 30 })).toMatchObject({ phase: 'idle', retry: false, wait: 30, round: 1 })
})
test('a network failure keeps the digits and is not a wrong code', () => {
  expect(play(full(), { type: 'submit' }, { type: 'failed' })).toMatchObject({ phase: 'idle', retry: false, alert: FAILED, digits: [...'123456'] })
})
