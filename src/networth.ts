import type { ApiBankLoan, ApiInvestment } from './api'
import type { Loan } from './store'

// Net worth = what you own at today's value, minus what you still owe. A loan counts with the balance left, never the EMI.

const sum = <T,>(l: T[], f: (x: T) => number) => l.reduce((a, x) => a + f(x), 0)
export const worth = (i: Pick<ApiInvestment, 'value' | 'invested'>) => i.value ?? i.invested
export const total = (l: ApiInvestment[]) => sum(l, worth)
export const left = (l: ApiBankLoan[]) => sum(l, x => x.left)

export type Line = [label: string, amount: number]
export type Sheet = { own: Line[]; owe: Line[]; assets: number; debts: number; net: number }

/** Loans between people count until they are repaid; a disputed one does not, because the two sides do not agree on it. */
export function sheet(money: ApiInvestment[], debts: ApiBankLoan[], loans: Loan[] = []): Sheet {
  const lines = (pairs: Line[]) => [...pairs.reduce((m, [k, v]) => m.set(k, (m.get(k) ?? 0) + v), new Map<string, number>())].filter(l => l[1] > 0).sort((a, b) => b[1] - a[1])
  const open = loans.filter(l => l.status !== 'disputed' && !l.repaid)
  const own = lines([...money.map((i): Line => [i.kind, worth(i)]), ...open.filter(l => l.dir === 'lent').map((l): Line => ['Money you lent', l.amount])])
  const owe = lines([...debts.map((l): Line => [l.kind, l.left]), ...open.filter(l => l.dir === 'borrowed').map((l): Line => ['Borrowed from people', l.amount])])
  const assets = sum(own, l => l[1]), owed = sum(owe, l => l[1])
  return { own, owe, assets, debts: owed, net: assets - owed }
}

/** The next day an EMI is due, as yyyy-mm-dd. An EMI on the 31st falls on the last day of a shorter month. */
export function nextEmi(l: Pick<ApiBankLoan, 'emiDay' | 'left' | 'start' | 'end'>, today: string): string | undefined {
  if (!l.emiDay || l.left <= 0) return
  const from = l.start && l.start > today ? l.start : today
  const [y, m] = from.split('-').map(Number)
  for (const add of [0, 1]) {
    const yy = y + Math.floor((m - 1 + add) / 12), mm = (m - 1 + add) % 12
    const d = Math.min(l.emiDay, new Date(Date.UTC(yy, mm + 1, 0)).getUTCDate())
    const iso = `${yy}-${String(mm + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
    if (iso >= from) return l.end && iso > l.end ? undefined : iso
  }
}
