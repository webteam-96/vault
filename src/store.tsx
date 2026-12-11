import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { getLoans, signOut, type ApiLoan } from './api'
import { loadVault } from './vault'

// Signed out, this holds demo data for the prototype screens. Signed in, items and family members are the
// owner's real ones from the API; loans, release settings and claims are still in memory only (phases 4 and 5).

export type Who = 'now' | 'after' | 'me'
export type Kind = 'photo' | 'file' | 'note'
export type Item = {
  id: string; title: string; type: string; kind: Kind; tab: 'family' | 'business'
  sealed: boolean; who: Who; members: string[]; reminder?: string; fields: [string, string][]
  wrappedKey?: string; hasFile?: boolean; fileName?: string; fileType?: string
  /** What the owner typed, kept so the details can be edited later. */
  raw?: { date: string; amount: string; note: string }
}
export type Member = { id: string; name: string; relation: string; phone: string; joined: boolean; publicKey?: JsonWebKey }
export type Loan = {
  id: string; dir: 'lent' | 'borrowed'; person: string; phone: string; amount: number; date: string
  note: string; status: 'waiting' | 'confirmed' | 'disputed'; history: [string, string][]
  reminder?: string; dispute?: string
}
export type Stage = 'none' | 'raised' | 'cancelled' | 'review' | 'waiting' | 'released'
export type Claim = {
  stage: Stage; approvals: string[]; agreed: number; paused: boolean
  cert: 'pending' | 'verified' | 'more'; releaseOn?: string
}
export type Draft = Partial<Item> & { editId?: string; editing?: boolean; file?: File }
export type State = {
  items: Item[]; members: Member[]; loans: Loan[]
  release: { days: number; trusted: string[] }
  claim: Claim; draft: Draft; newId?: string; lastLoan: string
  /** The confirmation link of the loan just recorded. The server shows it once. */
  lastLink?: string
}

export const TODAY = new Date().toLocaleDateString('en-CA') // today, as yyyy-mm-dd in local time
export const OWNER = 'Mahesh Joshi'
export const FAMILY_ME = 'm1' // the family-member screens are seen as Sunita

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

const seed = (): State => ({
  items: [
    { id: 'i1', title: 'LIC term policy', type: 'Insurance policy', kind: 'photo', tab: 'family', sealed: false, who: 'after', members: ['m1', 'm2'], reminder: '2027-01-14', fields: [['Policy number', '884213907'], ['Sum assured', '₹50,00,000'], ['Premium due', '14 Jan 2027']] },
    { id: 'i2', title: 'Flat sale deed, Pune', type: 'Property paper', kind: 'photo', tab: 'family', sealed: true, who: 'after', members: ['m1'], fields: [['Registered on', '3 Aug 2014'], ['Survey number', '112/4B']] },
    { id: 'i3', title: 'Health insurance card', type: 'Insurance policy', kind: 'photo', tab: 'family', sealed: false, who: 'now', members: ['m1', 'm2', 'm3'], reminder: '2027-03-02', fields: [['Policy number', 'H-20417733'], ['Cover', '₹10,00,000'], ['Renews on', '2 Mar 2027']] },
    { id: 'i4', title: 'Bank locker details', type: 'Note', kind: 'note', tab: 'family', sealed: true, who: 'after', members: ['m1'], fields: [['Note', 'Locker 214, Deccan branch. Key is in the steel cupboard, top shelf.']] },
    { id: 'i5', title: 'GST registration certificate', type: 'Business registration', kind: 'file', tab: 'business', sealed: false, who: 'me', members: [], fields: [['GSTIN', '27AAEPJ4821K1Z5']] },
    { id: 'i6', title: 'Shop rent agreement', type: 'Agreement', kind: 'photo', tab: 'business', sealed: false, who: 'now', members: ['m2'], reminder: '2027-06-30', fields: [['Monthly rent', '₹42,000'], ['Ends on', '30 Jun 2027']] },
    { id: 'i7', title: 'Partnership deed', type: 'Agreement', kind: 'file', tab: 'business', sealed: true, who: 'after', members: ['m2'], fields: [['Signed on', '11 Apr 2019']] },
  ],
  members: [
    { id: 'm1', name: 'Sunita Joshi', relation: 'Wife', phone: '9822011223', joined: true },
    { id: 'm2', name: 'Aarav Joshi', relation: 'Son', phone: '9822044556', joined: true },
    { id: 'm3', name: 'Kavya Joshi', relation: 'Daughter', phone: '9822077889', joined: false },
  ],
  loans: [
    { id: 'l0', dir: 'lent', person: 'Prakash Rao', phone: '9890011223', amount: 20000, date: '2026-12-08', note: 'For the shop shutter repair', status: 'waiting', history: [['Recorded', '2026-12-08']] },
    { id: 'l1', dir: 'lent', person: 'Dinesh Patel', phone: '9819912345', amount: 150000, date: '2026-11-12', note: 'For his new delivery van', status: 'confirmed', reminder: '2027-02-01', history: [['Recorded', '2026-11-12'], ['Confirmed by Dinesh Patel', '2026-11-13']] },
    { id: 'l2', dir: 'borrowed', person: 'Harish Kulkarni', phone: '9820055667', amount: 40000, date: '2026-10-02', note: 'Diwali stock', status: 'confirmed', history: [['Recorded', '2026-10-02'], ['Confirmed by Harish Kulkarni', '2026-10-02']] },
    { id: 'l3', dir: 'lent', person: 'Imran Shaikh', phone: '9833344556', amount: 25000, date: '2026-09-18', note: 'Hand loan', status: 'disputed', dispute: 'The amount is wrong. I borrowed ₹15,000.', history: [['Recorded', '2026-09-18'], ['Disputed by Imran Shaikh', '2026-09-20']] },
  ],
  release: { days: 14, trusted: ['m1', 'm2'] },
  claim: { stage: 'none', approvals: [], agreed: 1, paused: false, cert: 'pending' },
  draft: {},
  lastLoan: 'l0',
})

const day = (utc: string) => new Date(utc.endsWith('Z') ? utc : utc + 'Z').toLocaleDateString('en-CA')
const toLoan = (l: ApiLoan): Loan => ({
  id: l.id, dir: l.dir, person: l.person, phone: l.phone, amount: l.amount, date: l.date, note: l.note ?? '', status: l.status,
  dispute: l.dispute ?? undefined, reminder: l.reminder ?? undefined,
  history: [['Recorded', day(l.createdAt)], ...(l.answeredAt ? [[`${l.status === 'confirmed' ? 'Confirmed' : 'Disputed'} by ${l.person}`, day(l.answeredAt)] as [string, string]] : [])],
})

type Patch = Partial<State> | ((s: State) => Partial<State>)
type Store = {
  s: State; up: (p: Patch) => void; reset: () => void
  signedIn: boolean
  /** Loads the owner's real vault. Call after signing in and after every change. */
  refresh: (newId?: string) => Promise<void>
  leave: () => Promise<void>
}
const Ctx = createContext<Store | null>(null)

export function StoreProvider({ children }: { children: ReactNode }) {
  // ponytail: the demo claim is mirrored through localStorage so the mobile app and the web application (separate
  // pages) see the same claim. Goes away when phase 5 puts claims on the server.
  const savedClaim = () => { try { return JSON.parse(localStorage.getItem('vault-demo-claim') ?? 'null') as Claim | null } catch { return null } }
  const [s, setS] = useState(() => { const d = seed(); return { ...d, claim: savedClaim() ?? d.claim } })
  useEffect(() => { try { localStorage.setItem('vault-demo-claim', JSON.stringify(s.claim)) } catch { /* private mode */ } }, [s.claim])
  useEffect(() => {
    const f = (e: StorageEvent) => { const c = e.key === 'vault-demo-claim' && savedClaim(); if (c) setS(st => ({ ...st, claim: c })) }
    addEventListener('storage', f)
    return () => removeEventListener('storage', f)
  }, [])
  const [signedIn, setSignedIn] = useState(false)
  const real = useRef(false)
  const up = (p: Patch) => setS(s => ({ ...s, ...(typeof p === 'function' ? p(s) : p) }))
  const refresh = async (newId?: string) => {
    const [vault, rawLoans] = await Promise.all([loadVault(), getLoans()])
    const loans = rawLoans.map(toLoan)
    const first = !real.current
    real.current = true
    // On sign-in the demo loans and claims go away: a real owner starts with none.
    setS(st => ({ ...(first ? { ...seed(), release: { days: 14, trusted: [] } } : st), ...vault, loans, newId, draft: {} }))
    setSignedIn(true)
  }
  const leave = async () => {
    await signOut()
    real.current = false
    setSignedIn(false)
    setS(seed())
  }
  return <Ctx.Provider value={{ s, up, reset: () => setS(seed()), signedIn, refresh, leave }}>{children}</Ctx.Provider>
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
  ].sort((a, b) => a.date.localeCompare(b.date))

export const go = (path: string) => { location.hash = path }
