import { describe, expect, it } from 'vitest'
import { nextEmi, sheet } from './networth'
import type { ApiBankLoan, ApiInvestment } from './api'
import type { Loan } from './store'

const inv = (kind: string, invested: number, value: number | null) => ({ kind, invested, value }) as ApiInvestment
const debt = (kind: string, left: number) => ({ kind, left, amount: left * 2, emi: 999 }) as ApiBankLoan
const loan = (dir: string, amount: number, status = 'confirmed', repaid?: string) => ({ dir, amount, status, repaid }) as Loan

describe('net worth', () => {
  it('is what you own today minus what is still to pay', () => {
    const s = sheet([inv('Property', 35, 80), inv('Gold', 5, null), inv('Gold', 3, 10)], [debt('Home loan', 30)],
      [loan('lent', 4), loan('lent', 100, 'disputed'), loan('lent', 100, 'confirmed', '2026-01-01'), loan('borrowed', 2, 'waiting')])
    expect(s).toEqual({ own: [['Property', 80], ['Gold', 15], ['Money you lent', 4]], owe: [['Home loan', 30], ['Borrowed from people', 2]], assets: 99, debts: 32, net: 67 })
  })
  it('can be below zero, and leaves out a loan that is paid off', () => expect(sheet([], [debt('Car loan', 7), debt('Gold loan', 0)])).toMatchObject({ net: -7, owe: [['Car loan', 7]] }))
})
describe('next EMI', () => {
  const at = (emiDay: number | null, today: string, more = {}) => nextEmi({ emiDay, left: 1, start: null, end: null, ...more }, today)
  it('finds the next date', () => {
    expect([at(5, '2026-12-05'), at(5, '2026-12-06'), at(31, '2027-02-10'), at(31, '2026-04-30')]).toEqual(['2026-12-05', '2027-01-05', '2027-02-28', '2026-04-30'])
    expect(at(5, '2026-12-06', { start: '2027-03-10' })).toBe('2027-04-05')
  })
  it('has none when there is no day, nothing left, or the loan has ended', () => expect([at(null, '2026-12-05'), at(5, '2026-12-05', { left: 0 }), at(5, '2026-12-06', { end: '2026-12-31' })]).toEqual([undefined, undefined, undefined]))
})
