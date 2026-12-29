import { createContext, useContext, useState, type ReactNode } from 'react'
import { getBankLoans, getFamilyBankLoans, getFamilyInvestments, getInvestments, getLoans, getMe, getMyClaim, getMyPartners, getRelease, signOut, type ApiBankLoan, type ApiFamily, type ApiFamilyClaim, type ApiInvestment, type ApiLoan, type OwnerAlert, type PartnerAsk } from './api'
import { nextEmi } from './networth'
import { loadFamily, loadVault } from './vault'

// Everything here is the signed-in person's real data from the API. Signed out, it is empty.

export type Who = 'now' | 'after' | 'me'
export type Kind = 'photo' | 'file' | 'note'
export type Item = {
  id: string; title: string; type: string; kind: Kind; tab: 'family' | 'business'
  sealed: boolean; who: Who; members: string[]; reminder?: string; fields: [string, string][]
  wrappedKey?: string; hasFile?: boolean; fileName?: string; fileType?: string
  /** What the owner typed, kept so the details can be edited later. */
  raw?: { date: string; amount: string; note: string; doc?: string; values?: Record<string, string>; extra?: [string, string][] }
  /** Set on an item another owner shared with this person: `shareKey` is this person's copy of the item key. */
  shared?: boolean; shareKey?: string
}
export type Member = { id: string; name: string; relation: string; phone: string; joined: boolean; publicKey?: JsonWebKey }
export type Loan = {
  id: string; dir: 'lent' | 'borrowed'; person: string; phone: string; amount: number; date: string
  note: string; status: 'waiting' | 'confirmed' | 'disputed'; history: [string, string][]
  reminder?: string; dispute?: string
  /** The day the owner marked it as paid back. */
  repaid?: string
}
/** One owner who named this person as family: what they shared, and any claim about their death. */
export type FamilyView = Omit<ApiFamily, 'items' | 'claim'> & { claim?: ApiFamilyClaim; items: Item[] }
export type Draft = Partial<Item> & { editId?: string; editing?: boolean; file?: File }
export type State = {
  items: Item[]; members: Member[]; loans: Loan[]
  release: { days: number; trusted: string[] }
  /** Someone has reported this owner's death and it can still be cancelled. */
  alert?: OwnerAlert
  family: FamilyView[]
  /** This person's own investments, and what each family member chose to show them. */
  money: ApiInvestment[]; familyMoney: { memberId: string; items: ApiInvestment[] }[]
  /** The same for bank loans. */
  debts: ApiBankLoan[]; familyDebts: { memberId: string; items: ApiBankLoan[] }[]
  /** The person and tab open on the app's Family page, so it is the same after going back to it. */
  familyAt?: { id?: string; tab?: string }
  /** Partner firms that asked to see this person's status. */
  partners: PartnerAsk[]
  /** The person's own name, once they have given it (when inviting family or recording a loan). */
  name?: string
  /** The mobile number this account signs in with. */
  phone?: string
  photo?: string | null
  /** A death report being filled in, between its two screens. */
  report?: { memberId: string; date: string }
  draft: Draft; newId?: string; lastLoan: string
  /** What the loan tracker shows; unset shows every loan. */
  loanDir?: string; loanStatus?: string
  /** The confirmation link of the loan just recorded. The server shows it once. */
  lastLink?: string
}

export const TODAY = new Date().toLocaleDateString('en-CA') // today, as yyyy-mm-dd in local time

const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
export const addDays = (from: string, n: number) => {
  const d = new Date(from + 'T00:00')
  d.setDate(d.getDate() + n)
  return iso(d)
}
export const fmt = (s?: string) =>
  s ? new Date(s + 'T00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : ''
export const rupee = (n: number) => '₹' + new Intl.NumberFormat('en-IN').format(n)

const empty = (): State => ({ items: [], members: [], loans: [], release: { days: 14, trusted: [] }, family: [], money: [], familyMoney: [], debts: [], familyDebts: [], partners: [], draft: {}, lastLoan: '' })

/** A server time (UTC) as a local yyyy-mm-dd. */
export const day = (utc: string) => new Date(utc.endsWith('Z') ? utc : utc + 'Z').toLocaleDateString('en-CA')
const toLoan = (l: ApiLoan): Loan => ({
  id: l.id, dir: l.dir, person: l.person, phone: l.phone, amount: l.amount, date: l.date, note: l.note ?? '', status: l.status,
  dispute: l.dispute ?? undefined, reminder: l.reminder ?? undefined, repaid: l.repaidAt ? day(l.repaidAt) : undefined,
  history: [['Recorded', day(l.createdAt)], ...(l.answeredAt ? [[`${l.status === 'confirmed' ? 'Confirmed' : 'Disputed'} by ${l.person}`, day(l.answeredAt)] as [string, string]] : []), ...(l.repaidAt ? [['Marked as repaid', day(l.repaidAt)] as [string, string]] : [])],
})

type Patch = Partial<State> | ((s: State) => Partial<State>)
type Store = {
  s: State; up: (p: Patch) => void
  signedIn: boolean
  /** Loads everything for the signed-in person. Call after signing in and after every change. */
  refresh: (newId?: string) => Promise<void>
  leave: () => Promise<void>
  /** Empties this page without signing out: someone else (staff) has signed in on it. */
  drop: () => void
}
const Ctx = createContext<Store | null>(null)

export function StoreProvider({ children }: { children: ReactNode }) {
  const [s, setS] = useState(empty)
  const [signedIn, setSignedIn] = useState(false)
  const up = (p: Patch) => setS(s => ({ ...s, ...(typeof p === 'function' ? p(s) : p) }))
  const refresh = async (newId?: string) => {
    const [vault, rawLoans, release, alert, family, partners, me, money, familyMoney, debts, familyDebts] = await Promise.all([loadVault(), getLoans(), getRelease(), getMyClaim(), loadFamily(), getMyPartners(), getMe(), getInvestments(), getFamilyInvestments(), getBankLoans(), getFamilyBankLoans()])
    setS(st => ({ ...st, ...vault, loans: rawLoans.map(toLoan), release, alert, family, money, familyMoney, debts, familyDebts, partners, name: me.name ?? undefined, photo: me.photo, phone: me.phone, newId, draft: {} }))
    setSignedIn(true)
  }
  const drop = () => { setSignedIn(false); setS(empty()) }
  const leave = async () => { await signOut(); drop() }
  return <Ctx.Provider value={{ s, up, signedIn, refresh, leave, drop }}>{children}</Ctx.Provider>
}
export const useStore = () => useContext(Ctx)!

const list = (a: string[]) => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1])
export const names = (s: State, ids: string[]) => list(ids.map(id => s.members.find(m => m.id === id)?.name ?? '').filter(Boolean))
export const whoText = (s: State, i: Pick<Item, 'who' | 'members'>) =>
  i.who === 'me' ? 'Only you' : i.who === 'now' ? `Shared now with ${names(s, i.members)}` : `${names(s, i.members)}, after your death`

export const reminders = (s: State) =>
  [
    ...s.items.filter(i => i.reminder).map(i => ({ date: i.reminder!, label: i.title, sub: 'Renewal', href: '#/item/' + i.id })),
    ...s.loans.filter(l => l.reminder).map(l => ({ date: l.reminder!, label: `${l.person}, ${rupee(l.amount)}`, sub: 'Repayment', href: '#/loan/' + l.id })),
    ...s.debts.flatMap(l => { const date = nextEmi(l, TODAY); return date ? [{ date, label: l.emi ? `${l.kind}, ${rupee(l.emi)}` : l.kind, sub: l.emi ? 'EMI' : 'Payment', href: '#/bank-loan/' + l.id }] : [] }),
  ].sort((a, b) => a.date.localeCompare(b.date))

/** Whole days from today to a yyyy-mm-dd date, in words. */
export const inDays = (date: string) => {
  const n = Math.round((new Date(date + 'T00:00').getTime() - new Date(TODAY + 'T00:00').getTime()) / 86_400_000)
  return n < 0 ? 'Overdue' : n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : `In ${n} days`
}

export const go = (path: string) => { location.hash = path }
