// The demo build's server. It runs inside the browser and keeps everything in localStorage, so the mobile app and
// the web application (two pages, one origin) share the same data with no backend at all.
// It follows the rules of the real API in api/Vault.Api: same paths, same answers, same refusals. It is loaded only
// when the app is built with VITE_DEMO=1 (npm run build:demo); the normal build never includes this file.
// ponytail: no 5-codes-an-hour limit and no audit trail here, because a demo has neither an attacker nor an auditor.
import { restoreSession, signOut } from './api'

const REVIEWERS = ['9000000001', '9000000002']
const PARTNERS: Record<string, string> = { '9000000011': 'Mehta and Rao, Chartered Accountants' }
const STAFF: Record<string, string> = { '9000000001': 'Asha Patil', '9000000002': 'Rahul Verma', '9000000011': 'Nitin Mehta' }
const MAX_FILE = 1024 * 1024 // localStorage holds about 5 MB in all

type Access = { id: string; wrappedKey?: string | null }
type User = { id: string; phone: string; keyBundle?: Record<string, unknown>; name?: string; photo?: string | null }
type Member = { id: string; ownerId: string; name: string; relation: string; phone: string }
type Item = {
  id: string; ownerId: string; tab: string; kind: string; sealed: boolean; who: string; body: string; wrappedKey: string | null
  reminder: string | null; fileName: string | null; fileType: string | null; file: string | null; at: string; access: Access[]
}
type Loan = {
  id: string; ownerId: string; ownerName: string; dir: string; person: string; phone: string; amount: number; date: string; note: string | null
  link: string; status: string; dispute: string | null; reminder: string | null; createdAt: string; answeredAt: string | null; repaidAt: string | null
}
type Investment = { id: string; ownerId: string; kind: string; name: string; invested: number; value: number | null; date: string | null; quantity: string | null; note: string | null; updatedAt: string; shared: string[] }
type Debt = { id: string; ownerId: string; kind: string; lender: string; amount: number; left: number; emi: number | null; emiDay: number | null; rate: number | null; start: string | null; end: string | null; last4: string | null; note: string | null; updatedAt: string; shared: string[] }
type Claim = {
  id: string; ownerId: string; memberId: string; dateOfDeath: string; certName: string; certType: string; cert: string; raisedAt: string; reviewAt: string
  status: string; certVerified: boolean; needsMore: boolean; releaseAt: string | null; paused: boolean
  approvals: { phone: string; at: string }[]; agreed: string[]; documents: { id: number; name: string; type: string; file: string }[]
}
type Client = { id: number; partnerPhone: string; phone: string; name?: string | null; status: string; invitedAt: string; files?: string[] }
type Db = {
  users: User[]; sessions: Record<string, string>; otps: Record<string, { code: string; exp: number; tries: number }>
  members: Member[]; items: Item[]; loans: Loan[]; release: Record<string, { days: number; trusted: string[] }>; claims: Claim[]; clients: Client[]; n: number
  named?: boolean // the sample clients' names are filled in; see load()
  shared?: boolean // the extra papers shared with the sample owner are in; see addShared()
  money?: Investment[]
  moneySeeded?: boolean // see addMoney()
  debts?: Debt[]
  debtsSeeded?: boolean // see addDebts()
  firmFiles?: boolean // see addFirmFiles()
}

const KEY = 'vault-demo-4' // the number changes when the sample data does, so old browsers start again
const id = () => crypto.randomUUID()
const iso = (daysFromNow = 0) => new Date(Date.now() + daysFromNow * 864e5).toISOString()
const dateIn = (days = 0) => new Date(Date.now() + days * 864e5 + 5.5 * 36e5).toISOString().slice(0, 10) // India time, like the server
const mask = (p: string) => p.slice(0, 2) + '••••••' + p.slice(-2)
const isMobile = (p: unknown): p is string => typeof p === 'string' && /^[6-9]\d{9}$/.test(p)
const isDate = (d: unknown): d is string => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(Date.parse(d))
const size = (b64: string) => Math.floor(b64.length * 3 / 4)
const stage = (c: Claim) =>
  c.status !== 'open' ? c.status
  : c.releaseAt ? (!c.paused && Date.now() >= Date.parse(c.releaseAt) ? 'released' : 'waiting')
  : Date.now() >= Date.parse(c.reviewAt) ? 'review' : 'raised'

/** A sample certificate, so a reviewer has something to open. */
const cert = (name: string, date: string) => btoa(`<svg xmlns="http://www.w3.org/2000/svg" width="600" height="760" font-family="Georgia,serif"><rect width="600" height="760" fill="#fbfaf5"/><rect x="18" y="18" width="564" height="724" fill="none" stroke="#8e1b2b" stroke-width="3"/><text x="300" y="96" font-size="30" text-anchor="middle" fill="#2c1019">Certificate of Death</text><text x="300" y="128" font-size="15" text-anchor="middle" fill="#7a5d65">Sample document</text><text x="70" y="220" font-size="19" fill="#2c1019">Name of the deceased: ${name}</text><text x="70" y="264" font-size="19" fill="#2c1019">Date of death: ${date}</text><text x="70" y="308" font-size="19" fill="#2c1019">Place of death: Pune, Maharashtra</text><text x="70" y="352" font-size="19" fill="#2c1019">Registration number: D-2026-04417</text><circle cx="470" cy="610" r="52" fill="#8e1b2b"/><text x="470" y="617" font-size="15" text-anchor="middle" fill="#fff">REGISTRAR</text></svg>`)

/** More papers shared with the sample owner, from the brother and the mother. Also added once to data saved by an older version. */
function addShared(db: Db) {
  if (db.shared) return
  db.shared = true
  const share = (owner?: User, to?: Member, papers: [string, string, string][] = []) => {
    if (owner && to) for (const [title, type, note] of papers) db.items.push({
      id: id(), ownerId: owner.id, tab: 'family', kind: 'note', sealed: false, who: 'now', wrappedKey: null, reminder: null,
      body: JSON.stringify({ title, type, fields: [['Note', note]], raw: { date: '', amount: '', note } }), fileName: null, fileType: null, file: null, at: iso(-15), access: [{ id: to.id }],
    })
  }
  const ramesh = db.users.find(u => u.phone === '9822000001')
  share(ramesh, db.members.find(m => m.ownerId === ramesh?.id && m.phone === '9811100031'), [
    ['Father’s pension papers', 'Bank or investment', 'The pension book is in the steel cupboard at the Satara house.'], ['House tax receipt 2026', 'Bill or receipt', 'Paid at the Satara municipal office in April.'], ['Well and pump agreement', 'Agreement', 'Shared with the neighbouring farm until 2030.']])
  const sushila: User = { id: id(), phone: '9822000013', name: 'Sushila Rao' }
  if (db.users.some(u => u.phone === sushila.phone)) return
  const narendra: Member = { id: id(), ownerId: sushila.id, name: 'Narendra Rao', relation: 'Son', phone: '9811100031' }
  const suman: Member = { id: id(), ownerId: sushila.id, name: 'Suman Patil', relation: 'Daughter', phone: '9822000014' }
  db.users.push(sushila); db.members.push(narendra, suman); db.release[sushila.id] = { days: 14, trusted: [narendra.id, suman.id] }
  share(sushila, narendra, [['Health insurance card', 'Insurance policy', 'Show this card at the hospital desk.'], ['Bank locker details', 'Bank or investment', 'The locker key is with the family jeweller’s box.']])
}

/** Bank loans and savings for the same family, so there is a net worth to look at. Also splits the old "Gold or silver" kind in two. */
function addDebts(db: Db) {
  for (const i of db.money ?? []) if (i.kind === 'Gold or silver') i.kind = /silver/i.test(i.name) && !/gold/i.test(i.name) ? 'Silver' : 'Gold'
  if (db.debtsSeeded || !db.moneySeeded) return
  db.debtsSeeded = true
  const narendra = db.users.find(u => u.phone === '9811100031')!, pranav = db.users.find(u => u.phone === '9811100003')
  const link = db.members.find(m => m.ownerId === narendra.id && m.phone === '9811100003')
  const put = (ownerId: string, kind: string, lender: string, amount: number, left: number, emi: number | null, emiDay: number, rate: number | null, from: number, to: number | null, shared: string[] = []) => (db.debts ??= []).push({
    id: id(), ownerId, kind, lender, amount, left, emi, emiDay, rate, start: from ? dateIn(-from) : null, end: to ? dateIn(to) : null, last4: null, note: null, updatedAt: iso(-3), shared })
  put(narendra.id, 'Home loan', 'Sample Housing Finance', 3000000, 1840000, 28500, 5, 8.6, 2900, 2900)
  put(narendra.id, 'Car loan', 'Sample Bank', 700000, 265000, 14200, 10, 9.2, 1100, 700)
  put(narendra.id, 'Credit card dues', 'Sample Bank', 32400, 32400, null, 18, null, 0, null)
  if (pranav && link) put(pranav.id, 'Education loan', 'Sample Co-operative Bank', 600000, 410000, 9800, 7, 9.5, 900, 1500, [link.id])
  const own = (kind: string, name: string, invested: number, value: number | null, ago: number) => db.money!.push({ id: id(), ownerId: narendra.id, kind, name, invested, value, date: ago ? dateIn(-ago) : null, quantity: null, note: null, updatedAt: iso(-3), shared: [] })
  own('Bank savings', 'Savings account', 340000, null, 0); own('Vehicle', 'Family car', 950000, 620000, 1100)
  const wife = db.users.find(u => u.phone === '9811100002'), wlink = db.members.find(m => m.ownerId === narendra.id && m.phone === '9811100002')
  if (wife && wlink) db.money!.push({ id: id(), ownerId: wife.id, kind: 'Silver', name: 'Silver pooja set', invested: 42000, value: 71000, date: dateIn(-1900), quantity: '650 grams', note: null, updatedAt: iso(-3), shared: [wlink.id] })
}

/** The sample owner's family with investments to look at. It waits until the owner has added the family (src/demo.ts). */
function addMoney(db: Db) {
  const narendra = db.users.find(u => u.phone === '9811100031')
  const family = db.members.filter(m => m.ownerId === narendra?.id)
  if (db.moneySeeded || !narendra || !['9811100002', '9811100003', '9811100004'].every(p => family.some(m => m.phone === p))) return
  db.moneySeeded = true
  if (!family.some(m => m.phone === '9822000013')) { const m = { id: id(), ownerId: narendra.id, name: 'Sushila Rao', relation: 'Mother', phone: '9822000013' }; db.members.push(m); family.push(m) }
  const put = (phone: string, rows: [kind: string, name: string, invested: number, value: number, boughtDaysAgo: number, quantity?: string][]) => {
    const m = family.find(x => x.phone === phone)!
    let u = db.users.find(x => x.phone === phone)
    if (!u) db.users.push(u = { id: id(), phone, name: m.name })
    for (const [kind, name, invested, value, ago, quantity] of rows) (db.money ??= []).push({
      id: id(), ownerId: u.id, kind, name, invested, value, date: dateIn(-ago), quantity: quantity ?? null, note: null, updatedAt: iso(-3), shared: phone === narendra.phone ? [] : [m.id],
    })
  }
  put('9811100003', [['Gold', 'Gold coins', 180000, 236000, 540, '24 grams'], ['Mutual fund', 'Nifty index fund', 240000, 291000, 900, '1,120 units'], ['Shares', 'Bank and IT shares', 95000, 88000, 300, '64 shares']])
  put('9811100002', [['Gold', 'Gold bangles', 320000, 465000, 2100, '46 grams'], ['Fixed deposit', 'Bank fixed deposit', 300000, 318500, 330], ['PPF, EPF or NPS', 'PPF account', 450000, 612000, 2900]])
  put('9822000013', [['Fixed deposit', 'Senior citizen deposit', 500000, 541000, 400], ['Gold', 'Gold chain', 60000, 142000, 5200, '14 grams']])
  const own = (kind: string, name: string, invested: number, value: number, ago: number, quantity: string | null = null) =>
    db.money!.push({ id: id(), ownerId: narendra.id, kind, name, invested, value, date: dateIn(-ago), quantity, note: null, updatedAt: iso(-3), shared: [] })
  own('Mutual fund', 'Large cap fund', 400000, 528000, 1500, '2,310 units'); own('Property', 'Shop, Laxmi Road', 3500000, 5200000, 4300)
}

function seed(): Db {
  const db: Db = { users: [], sessions: {}, otps: {}, members: [], items: [], loans: [], release: {}, claims: [], clients: [], n: 1, named: true }
  const owner = (name: string, phone: string, days: number, family: [string, string, string][]) => {
    const u = { id: id(), phone, name }
    db.users.push(u)
    const ms = family.map(([n, relation, p]) => ({ id: id(), ownerId: u.id, name: n, relation, phone: p }))
    db.members.push(...ms)
    db.release[u.id] = { days, trusted: ms.slice(0, 2).map(m => m.id) }
    return { u, ms }
  }
  const paper = (ownerId: string, title: string, type: string, renewsIn: number | null, who = 'me', access: Access[] = []) => db.items.push({
    id: id(), ownerId, tab: 'family', kind: 'note', sealed: false, who, wrappedKey: null, reminder: renewsIn === null ? null : dateIn(renewsIn),
    body: JSON.stringify({ title, type, fields: [['Note', 'Sample paper.']], raw: { date: renewsIn === null ? '' : dateIn(renewsIn), amount: '', note: 'Sample paper.' } }),
    fileName: null, fileType: null, file: null, at: iso(-20), access,
  })
  const claim = (o: ReturnType<typeof owner>, raisedDaysAgo: number, more: Partial<Claim>, agreed = 2) => db.claims.push({
    id: id(), ownerId: o.u.id, memberId: o.ms[0].id, dateOfDeath: dateIn(-raisedDaysAgo - 2), certName: 'death-certificate.svg', certType: 'image/svg+xml',
    cert: cert(o.u.name!, dateIn(-raisedDaysAgo - 2)), raisedAt: iso(-raisedDaysAgo), reviewAt: iso(3 - raisedDaysAgo), status: 'open', certVerified: false, needsMore: false,
    releaseAt: null, paused: false, approvals: [], agreed: o.ms.slice(0, agreed).map(m => m.id), documents: [], ...more,
  })
  const both = (daysAgo: number) => REVIEWERS.map(phone => ({ phone, at: iso(-daysAgo) }))

  // The sample owner from "See a demo" (9811100031) is this person's brother and this firm's invited client.
  const ramesh = owner('Ramesh Rao', '9822000001', 14, [['Anita Rao', 'Wife', '9822000011'], ['Rohan Rao', 'Son', '9822000012'], ['Narendra Rao', 'Brother', '9811100031']])
  paper(ramesh.u.id, 'Family land papers, Satara', 'Property paper', null, 'now', [{ id: ramesh.ms[2].id }])
  paper(ramesh.u.id, 'Car insurance', 'Insurance policy', 8)
  paper(ramesh.u.id, 'Term policy', 'Insurance policy', 19)
  const lata = owner('Lata Deshmukh', '9822000002', 7, [['Vivek Deshmukh', 'Son', '9822000021'], ['Neha Deshmukh', 'Daughter', '9822000022']])
  paper(lata.u.id, 'Health insurance', 'Insurance policy', 12)
  claim(lata, 0, {}, 1)
  const suresh = owner('Suresh Nair', '9822000003', 14, [['Priya Nair', 'Wife', '9822000031'], ['Arjun Nair', 'Son', '9822000032'], ['Meena Pillai', 'Sister', '9822000033']])
  claim(suresh, 5, {})
  const farida = owner('Farida Shaikh', '9822000004', 30, [['Imran Shaikh', 'Son', '9822000041'], ['Sana Shaikh', 'Daughter', '9822000042']])
  claim(farida, 6, { certVerified: true, approvals: [{ phone: REVIEWERS[1], at: iso(-1) }] }, 1)
  const gopal = owner('Gopal Iyer', '9822000005', 14, [['Shanta Iyer', 'Wife', '9822000051'], ['Karthik Iyer', 'Son', '9822000052']])
  claim(gopal, 12, { certVerified: true, approvals: both(5), releaseAt: iso(9) })
  const kamala = owner('Kamala Reddy', '9822000006', 7, [['Ravi Reddy', 'Son', '9822000061'], ['Divya Reddy', 'Daughter', '9822000062']])
  claim(kamala, 20, { certVerified: true, approvals: both(10), releaseAt: iso(-3) })

  const vinod = owner('Vinod Agarwal', '9822000007', 14, [['Sarita Agarwal', 'Wife', '9822000071'], ['Nikhil Agarwal', 'Son', '9822000072']])
  paper(vinod.u.id, 'Shop insurance', 'Insurance policy', 5)
  paper(vinod.u.id, 'Fixed deposit', 'Bank or investment', 24)
  claim(vinod, 1, {}, 1)
  const shobha = owner('Shobha Menon', '9822000008', 14, [['Deepa Menon', 'Daughter', '9822000081'], ['Ajay Menon', 'Son', '9822000082']])
  paper(shobha.u.id, 'Home loan papers', 'Bank or investment', 15)
  claim(shobha, 4, { needsMore: true })
  const joseph = owner("Joseph D'Souza", '9822000009', 30, [["Maria D'Souza", 'Wife', '9822000091'], ["Kevin D'Souza", 'Son', '9822000092']])
  claim(joseph, 9, { certVerified: true, approvals: both(2), releaseAt: iso(28), paused: true })
  const anil = owner('Anil Bhosale', '9822000010', 7, [['Sunanda Bhosale', 'Wife', '9822000101'], ['Tejas Bhosale', 'Son', '9822000102']])
  claim(anil, 30, { certVerified: true, approvals: both(18), releaseAt: iso(-11) })
  const rekha = owner('Rekha Pandey', '9822000011', 14, [['Amit Pandey', 'Son', '9822000111'], ['Pooja Pandey', 'Daughter', '9822000112']])
  paper(rekha.u.id, 'Health insurance', 'Insurance policy', 3)
  paper(rekha.u.id, 'Locker rent', 'Bill or receipt', 27)

  const firm = Object.keys(PARTNERS)[0]
  const client = (phone: string, status: string, daysAgo: number, name: string | null = null) => db.clients.push({ id: db.n++, partnerPhone: firm, phone, name, status, invitedAt: iso(-daysAgo) })
  client(ramesh.u.phone, 'active', 40, 'Ramesh Rao'); client(lata.u.phone, 'active', 33, 'Lata Deshmukh'); client(gopal.u.phone, 'active', 21, 'Gopal Iyer')
  client(vinod.u.phone, 'active', 18, 'Vinod Agarwal'); client(shobha.u.phone, 'active', 12, 'Shobha Menon'); client(rekha.u.phone, 'active', 6, 'Rekha Pandey')
  client('9811100031', 'invited', 2, 'Narendra Rao'); client('9833300007', 'invited', 9, 'Sunil Gokhale'); client('9833300008', 'invited', 15, 'Farhan Qureshi'); client('9833300010', 'invited', 4, 'Kavita Shinde')
  client('9833300011', 'invited', 1, 'Leela Rao'); client('9833300009', 'declined', 26, 'Prakash Menon'); client('9833300012', 'declined', 30, 'Usha Bhatt')
  addShared(db)
  addFirmFiles(db)
  return db
}

/** Two sample clients already show the firm a file. Done once, also for data saved before this existed. */
function addFirmFiles(db: Db) {
  if (db.firmFiles) return
  db.firmFiles = true
  for (const [phone, title] of [['9822000001', 'Car insurance'], ['9822000007', 'Fixed deposit']]) {
    const u = db.users.find(x => x.phone === phone), c = db.clients.find(x => x.phone === phone && x.status === 'active')
    const i = u && db.items.find(x => x.ownerId === u.id && !x.sealed && x.body.includes(title))
    if (c && i) c.files = [i.id]
  }
}

/** What this client shows the firm right now. Every read goes through here, so taking access away works at once. */
const firmFiles = (d: Db, c: Client) => {
  const u = c.status === 'active' ? d.users.find(x => x.phone === c.phone) : undefined
  return u ? d.items.filter(i => i.ownerId === u.id && !i.sealed && c.files?.includes(i.id)) : []
}

let db: Db | undefined
addEventListener('storage', e => { if (e.key === KEY) db = undefined }) // another tab changed the data: read it again
const load = (): Db => db ??= fillNames(JSON.parse(localStorage.getItem(KEY) ?? 'null')) ?? seed()
/** Older sample data had clients without a name. Fill them in once, keep everything the user changed, and never undo a name they clear later. */
function fillNames(old: Db | null) {
  if (old && !old.named) {
    const now = seed().clients
    for (const c of old.clients) c.name ??= now.find(n => n.phone === c.phone)?.name
    old.named = true
  }
  if (old) { addShared(old); addFirmFiles(old) }
  return old
}
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(db)) } catch { /* storage is full: the change lasts until this page closes */ } }

class Refuse extends Error { constructor(public status: number, public data: unknown) { super('refused') } }
const no = (status: number, detail?: string): never => { throw new Refuse(status, detail ? { detail } : null) }
const bytes = (b64: string | null | undefined) => b64 ? Uint8Array.from(atob(b64), c => c.charCodeAt(0)) : no(404)

function issue(d: Db, key: string) {
  const code = String(Math.floor(Math.random() * 1e6)).padStart(6, '0')
  d.otps[key] = { code, exp: Date.now() + 5 * 60e3, tries: 3 }
  return { devCode: code }
}
function check(d: Db, key: string, code: unknown) {
  const o = d.otps[key]
  if (!o || o.exp < Date.now() || o.tries <= 0) throw new Refuse(400, { error: 'This code has expired. Ask for a new one.', triesLeft: 0 })
  if (o.code !== code) { o.tries--; save(); throw new Refuse(400, { error: 'That code is not right.', triesLeft: o.tries }) }
  o.tries = 0
}

type B = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
type Ctx = { d: Db; me: User; b: B; a: string[] }
type Route = [method: string, path: RegExp, run: (c: Ctx) => unknown, open?: boolean]
const ID = '([^/]+)'

const nameOf = (d: Db, userId: string) => { const u = d.users.find(x => x.id === userId)!; return u.name ?? 'The owner of +91 ' + mask(u.phone) }
/** Sample people have a name before they save one. Only the sample numbers: what a user calls a relative is not that person's own name. */
const sampleName = (d: Db, phone: string) => STAFF[phone] ?? (phone.startsWith('98220000') ? d.members.find(m => m.phone === phone)?.name : undefined)
const setName = (me: User, name: unknown) => { if (typeof name === 'string' && name.trim() && name.trim().length <= 80) me.name = name.trim() }
const mine = <T extends { id: string; ownerId: string }>(rows: T[], me: User, rowId: string) => rows.find(r => r.id === rowId && r.ownerId === me.id) ?? no(404)
const latest = (d: Db, ownerId: string) => d.claims.filter(c => c.ownerId === ownerId).sort((x, y) => y.raisedAt.localeCompare(x.raisedAt))[0]
const openClaim = (d: Db, me: User) => { const c = d.claims.filter(x => x.ownerId === me.id && x.status === 'open').sort((x, y) => y.raisedAt.localeCompare(x.raisedAt))[0]; return c && stage(c) !== 'released' ? c : undefined }
const days = (d: Db, ownerId: string) => d.release[ownerId]?.days ?? 14
const trusted = (d: Db, ownerId: string) => d.release[ownerId]?.trusted ?? []
const reviewer = (c: Ctx) => { if (!REVIEWERS.includes(c.me.phone)) no(403); return c.d.claims.find(x => x.id === c.a[0]) ?? no(404) }
const fileOf = (file: unknown) => {
  if (file == null) return null
  if (typeof file !== 'string' || !/^[A-Za-z0-9+/]*=*$/.test(file)) return no(400, 'The file did not arrive intact.')
  if (size(file) > MAX_FILE) return no(400, 'In this demo, files can be up to 1 MB.')
  return file
}
function accessProblem(c: Ctx, who: unknown, members: Access[] = []) {
  if (who !== 'me' && who !== 'now' && who !== 'after') no(400, 'Choose who sees this item.')
  if (who === 'me') { if (members.length) no(400, 'An item only you see cannot name family members.'); return }
  if (!members.length) no(400, 'Pick at least one family member.')
  if (new Set(members.map(m => m.id)).size !== members.length) no(400, 'A family member is listed twice.')
  if (!members.every(m => c.d.members.some(x => x.id === m.id && x.ownerId === c.me.id))) no(400, 'One of these people is not in your family list.')
}

const KINDS = ['Gold', 'Silver', 'Mutual fund', 'Shares', 'Fixed deposit', 'Bank savings', 'PPF, EPF or NPS', 'Life insurance', 'Property', 'Vehicle', 'Other']
/** A record can be shown only to someone who has this person in their family list. */
function canSee(d: Db, me: User, shared: string[]) {
  if (new Set(shared).size !== shared.length) no(400, 'A person is listed twice.')
  if (!shared.every(x => d.members.some(m => m.id === x && m.phone === me.phone))) no(400, 'One of these people has not added you to their family.')
}
const DEBTS = ['Home loan', 'Car loan', 'Two-wheeler loan', 'Gold loan', 'Education loan', 'Personal loan', 'Business loan', 'Loan against property', 'Credit card dues', 'Other loan']
/** The same checks as the server's BankLoansController. */
function debt({ d, me, b }: Ctx) {
  const lender = String(b.lender ?? '').trim(), note = String(b.note ?? '').trim(), shared: string[] = b.shared ?? [], MAX = 1e9
  if (!DEBTS.includes(b.kind)) no(400, 'Choose what kind of loan it is.')
  if (!lender || lender.length > 80) no(400, 'Enter the name of the bank or company.')
  if (!(b.amount >= 1 && b.amount <= MAX)) no(400, 'Enter the loan amount in rupees.')
  if (!(b.left >= 0 && b.left <= MAX)) no(400, 'Enter how much is still to pay, in rupees.')
  if (b.emi != null && !(b.emi >= 1 && b.emi <= MAX)) no(400, 'Enter the monthly EMI in rupees.')
  if (b.emiDay != null && !(b.emiDay >= 1 && b.emiDay <= 31)) no(400, 'The EMI day is a number from 1 to 31.')
  if (b.rate != null && !(b.rate >= 0 && b.rate <= 100)) no(400, 'Enter the interest rate as a percentage, such as 8.5.')
  if ((b.start != null && !isDate(b.start)) || (b.end != null && !isDate(b.end))) no(400, 'The date is not valid.')
  if (b.start && b.end && b.end < b.start) no(400, 'The loan cannot end before it starts.')
  if (b.last4 != null && !/^\d{4}$/.test(b.last4)) no(400, 'Enter only the last 4 digits of the account.')
  if (note.length > 500) no(400, 'Keep the note under 500 characters.')
  canSee(d, me, shared)
  return { kind: b.kind as string, lender, amount: Number(b.amount), left: Number(b.left), emi: b.emi ?? null, emiDay: b.emiDay ?? null, rate: b.rate ?? null, start: b.start ?? null, end: b.end ?? null, last4: b.last4 ?? null, note: note || null, updatedAt: iso(), shared } as Omit<Debt, 'id' | 'ownerId'>
}
/** The same checks as the server's InvestmentsController. */
function investment({ d, me, b }: Ctx) {
  const name = String(b.name ?? '').trim(), quantity = String(b.quantity ?? '').trim(), note = String(b.note ?? '').trim(), shared: string[] = b.shared ?? []
  if (!KINDS.includes(b.kind)) no(400, 'Choose what kind of investment it is.')
  if (!name || name.length > 80) no(400, 'Enter a name for this investment.')
  if (!(b.invested >= 1 && b.invested <= 1e9)) no(400, 'Enter the amount invested in rupees.')
  if (b.value != null && !(b.value >= 0 && b.value <= 1e9)) no(400, 'Enter the value today in rupees.')
  if (b.date != null && (!isDate(b.date) || b.date > dateIn())) no(400, 'Enter the date of the investment. It cannot be in the future.')
  if (quantity.length > 40) no(400, 'Keep the quantity under 40 characters.')
  if (note.length > 500) no(400, 'Keep the note under 500 characters.')
  canSee(d, me, shared)
  return { kind: b.kind as string, name, invested: Number(b.invested), value: b.value == null ? null : Number(b.value), date: (b.date ?? null) as string | null, quantity: quantity || null, note: note || null, updatedAt: iso(), shared }
}

const routes: Route[] = [
  // Sign-in
  ['POST', /^\/auth\/otp$/, ({ d, b }) => isMobile(b.phone) ? issue(d, b.phone) : no(400, 'Enter a 10-digit Indian mobile number.'), true],
  ['POST', /^\/auth\/verify$/, ({ d, b }) => {
    check(d, b.phone ?? '', b.code)
    let u = d.users.find(x => x.phone === b.phone)
    const isNew = !u
    if (!u) d.users.push(u = { id: id(), phone: b.phone })
    const token = id() + id()
    d.sessions[token] = u.id
    return { token, isNew, hasKeys: !!u.keyBundle }
  }, true],
  ['DELETE', /^\/auth\/session$/, () => undefined],

  // Account
  ['GET', /^\/me$/, ({ d, me }) => ({ phone: me.phone, hasKeys: !!me.keyBundle, name: me.name ?? sampleName(d, me.phone) ?? null, photo: me.photo ?? null, isReviewer: REVIEWERS.includes(me.phone), partnerFirm: PARTNERS[me.phone] ?? null })],
  ['PUT', /^\/me\/name$/, ({ me, b }) => { const n = typeof b.name === 'string' ? b.name.trim() : ''; if (!n || n.length > 80) no(400, 'Enter your name.'); me.name = n }],
  ['PUT', /^\/me\/photo$/, ({ me, b }) => { if (b.photo !== null && (typeof b.photo !== 'string' || !/^\/9j\/[A-Za-z0-9+/]*=*$/.test(b.photo) || size(b.photo) > 100 * 1024)) no(400, 'Choose a JPG picture of up to 100 KB.'); me.photo = b.photo }],
  ['GET', /^\/me\/keys$/, ({ me }) => me.keyBundle ?? no(404)],
  ['PUT', /^\/me\/keys$/, ({ me, b }) => { if (me.keyBundle) no(409, 'Keys are already set for this account.'); me.keyBundle = b }],
  ['PUT', /^\/me\/keys\/password$/, ({ me, b }) => { if (!me.keyBundle) no(409, 'Set up your keys first.'); me.keyBundle!.password = { salt: b.salt, iv: b.iv, key: b.key } }],
  ['POST', /^\/me\/delete-code$/, ({ d, me }) => issue(d, 'delete:' + me.id)],
  ['POST', /^\/me\/delete$/, ({ d, me, b }) => {
    check(d, 'delete:' + me.id, b.code)
    if (d.claims.some(c => c.ownerId === me.id && c.status === 'open')) { save(); no(409, 'Someone has reported your death. Cancel that claim before deleting your account.') }
    const gone = <T extends { ownerId: string }>(rows: T[]) => rows.filter(r => r.ownerId !== me.id)
    d.claims = gone(d.claims); d.items = gone(d.items); d.members = gone(d.members); d.loans = gone(d.loans); d.money = gone(d.money ?? []); d.debts = gone(d.debts ?? [])
    for (const i of [...d.money, ...d.debts]) i.shared = i.shared.filter(x => d.members.some(m => m.id === x))
    delete d.release[me.id]
    d.clients = d.clients.filter(p => p.phone !== me.phone)
    d.users = d.users.filter(u => u.id !== me.id)
    for (const t of Object.keys(d.sessions)) if (d.sessions[t] === me.id) delete d.sessions[t]
  }],

  // Family members
  ['GET', /^\/members$/, ({ d, me }) => d.members.filter(m => m.ownerId === me.id).map(m => {
    const pk = (d.users.find(u => u.phone === m.phone)?.keyBundle?.identity as { publicKey?: unknown } | undefined)?.publicKey ?? null
    return { id: m.id, name: m.name, relation: m.relation, phone: m.phone, joined: !!pk || (d.money ?? []).some(x => x.shared.includes(m.id)), publicKey: pk }
  })],
  ['POST', /^\/members$/, ({ d, me, b }) => {
    const name = String(b.name ?? '').trim(), relation = String(b.relation ?? '').trim()
    if (!name || name.length > 80) no(400, 'Enter their name.')
    if (!relation || relation.length > 40) no(400, 'Choose their relationship to you.')
    if (!isMobile(b.phone)) no(400, 'Enter a 10-digit Indian mobile number.')
    if (b.phone === me.phone) no(400, 'That is your own number.')
    if (d.members.some(m => m.ownerId === me.id && m.phone === b.phone)) no(409, 'This person is already in your family list.')
    const m = { id: id(), ownerId: me.id, name, relation, phone: b.phone as string }
    d.members.push(m)
    setName(me, b.yourName)
    return { id: m.id }
  }],

  // Items
  ['GET', /^\/items$/, ({ d, me }) => d.items.filter(i => i.ownerId === me.id).sort((x, y) => y.at.localeCompare(x.at)).map(({ file, access, ownerId, at, ...i }) => ({ ...i, hasFile: !!file, createdAt: at, members: access.map(x => ({ id: x.id, hasKey: !!x.wrappedKey })) }))],
  ['POST', /^\/items$/, c => {
    const { d, me, b } = c
    if (b.tab !== 'family' && b.tab !== 'business') no(400, 'Choose Family or Business.')
    if (!['photo', 'file', 'note'].includes(b.kind)) no(400, 'Unknown kind of item.')
    if (typeof b.body !== 'string' || !b.body || b.body.length > 20000) no(400, 'The item has no details, or too many.')
    if (b.sealed && !b.wrappedKey) no(400, 'A sealed item must carry its wrapped key.')
    if (b.sealed && b.reminder != null) no(400, 'A sealed item cannot have a reminder, because Vault cannot read it.')
    if (!b.sealed && b.wrappedKey != null) no(400, 'Only sealed items carry a key.')
    if (b.reminder != null && !isDate(b.reminder)) no(400, 'The reminder date is not valid.')
    accessProblem(c, b.who, b.members)
    const item: Item = {
      id: id(), ownerId: me.id, tab: b.tab, kind: b.kind, sealed: !!b.sealed, who: b.who, body: b.body, wrappedKey: b.wrappedKey ?? null, reminder: b.reminder ?? null,
      fileName: b.fileName ?? null, fileType: b.fileType ?? null, file: fileOf(b.file), at: iso(), access: (b.members ?? []).map((m: Access) => ({ id: m.id, wrappedKey: m.wrappedKey ?? null })),
    }
    d.items.push(item)
    return { id: item.id }
  }],
  ['GET', new RegExp(`^/items/${ID}/file$`), ({ d, me, a }) => bytes(mine(d.items, me, a[0]).file)],
  ['PUT', new RegExp(`^/items/${ID}$`), ({ d, me, a, b }) => {
    const i = mine(d.items, me, a[0])
    if (b.tab !== 'family' && b.tab !== 'business') no(400, 'Choose Family or Business.')
    if (typeof b.body !== 'string' || !b.body || b.body.length > 20000) no(400, 'The item has no details, or too many.')
    if (i.sealed && b.reminder != null) no(400, 'A sealed item cannot have a reminder, because Vault cannot read it.')
    if (b.reminder != null && !isDate(b.reminder)) no(400, 'The reminder date is not valid.')
    Object.assign(i, { tab: b.tab, body: b.body, reminder: b.reminder ?? null })
  }],
  ['DELETE', new RegExp(`^/items/${ID}$`), ({ d, me, a }) => { const i = mine(d.items, me, a[0]); d.items = d.items.filter(x => x !== i) }],
  ['PUT', new RegExp(`^/items/${ID}/access$`), c => {
    const i = mine(c.d.items, c.me, c.a[0])
    accessProblem(c, c.b.who, c.b.members)
    i.who = c.b.who
    i.access = (c.b.members ?? []).map((m: Access) => ({ id: m.id, wrappedKey: m.wrappedKey ?? null }))
  }],

  // Loans
  ['GET', /^\/loans$/, ({ d, me }) => d.loans.filter(l => l.ownerId === me.id).sort((x, y) => y.createdAt.localeCompare(x.createdAt)).map(({ link, ownerId, ownerName, ...l }) => l)],
  ['POST', /^\/loans$/, ({ d, me, b }) => {
    const person = String(b.person ?? '').trim(), yourName = String(b.yourName ?? '').trim()
    if (b.dir !== 'lent' && b.dir !== 'borrowed') no(400, 'Choose whether you lent or borrowed.')
    if (!person || person.length > 80) no(400, "Enter the other person's name.")
    if (!yourName || yourName.length > 80) no(400, 'Enter your name, so they know who is asking.')
    if (!isMobile(b.phone)) no(400, 'Enter a 10-digit Indian mobile number.')
    if (!(b.amount >= 1 && b.amount <= 1e9)) no(400, 'Enter the amount in rupees.')
    if (!isDate(b.date) || b.date > dateIn()) no(400, 'Enter the date of the loan. It cannot be in the future.')
    if (String(b.note ?? '').length > 500) no(400, 'Keep the note under 500 characters.')
    if (b.phone === me.phone) no(400, 'That is your own number.')
    const loan: Loan = {
      id: id(), ownerId: me.id, ownerName: yourName, dir: b.dir, person, phone: b.phone, amount: Number(b.amount), date: b.date, note: String(b.note ?? '').trim() || null,
      link: id().replace(/-/g, '').slice(0, 24), status: 'waiting', dispute: null, reminder: null, createdAt: iso(), answeredAt: null, repaidAt: null,
    }
    d.loans.push(loan)
    setName(me, yourName)
    return { id: loan.id, link: loan.link }
  }],
  ['PUT', new RegExp(`^/loans/${ID}/reminder$`), ({ d, me, a, b }) => {
    const l = mine(d.loans, me, a[0])
    if (b.reminder != null && !isDate(b.reminder)) no(400, 'The reminder date is not valid.')
    l.reminder = b.reminder ?? null
  }],
  ['PUT', new RegExp(`^/loans/${ID}/repaid$`), ({ d, me, a, b }) => { const l = mine(d.loans, me, a[0]); l.repaidAt = b.repaid ? l.repaidAt ?? iso() : null }],
  ['DELETE', new RegExp(`^/loans/${ID}$`), ({ d, me, a }) => { const l = mine(d.loans, me, a[0]); d.loans = d.loans.filter(x => x !== l) }],

  // Investments
  ['GET', /^\/investments$/, ({ d, me }) => (d.money ?? []).filter(i => i.ownerId === me.id).sort((x, y) => y.updatedAt.localeCompare(x.updatedAt)).map(({ ownerId, ...i }) => i)],
  ['GET', /^\/investments\/family$/, ({ d, me }) => d.members.filter(m => m.ownerId === me.id)
    .map(m => ({ memberId: m.id, items: (d.money ?? []).filter(i => i.shared.includes(m.id)).map(({ ownerId, ...i }) => ({ ...i, shared: [] })) })).filter(f => f.items.length)],
  ['POST', /^\/investments$/, c => { const i = { id: id(), ownerId: c.me.id, ...investment(c) }; (c.d.money ??= []).push(i); return { id: i.id } }],
  ['PUT', new RegExp(`^/investments/${ID}$`), c => { Object.assign(mine(c.d.money ?? [], c.me, c.a[0]), investment(c)) }],
  ['DELETE', new RegExp(`^/investments/${ID}$`), ({ d, me, a }) => { const i = mine(d.money ?? [], me, a[0]); d.money = d.money!.filter(x => x !== i) }],

  // Bank loans
  ['GET', /^\/bank-loans$/, ({ d, me }) => (d.debts ?? []).filter(i => i.ownerId === me.id).sort((x, y) => y.updatedAt.localeCompare(x.updatedAt)).map(({ ownerId, ...i }) => i)],
  ['GET', /^\/bank-loans\/family$/, ({ d, me }) => d.members.filter(m => m.ownerId === me.id)
    .map(m => ({ memberId: m.id, items: (d.debts ?? []).filter(i => i.shared.includes(m.id)).map(({ ownerId, ...i }) => ({ ...i, shared: [] })) })).filter(f => f.items.length)],
  ['POST', /^\/bank-loans$/, c => { const i = { id: id(), ownerId: c.me.id, ...debt(c) }; (c.d.debts ??= []).push(i); return { id: i.id } }],
  ['PUT', new RegExp(`^/bank-loans/${ID}$`), c => { Object.assign(mine(c.d.debts ?? [], c.me, c.a[0]), debt(c)) }],
  ['DELETE', new RegExp(`^/bank-loans/${ID}$`), ({ d, me, a }) => { const i = mine(d.debts ?? [], me, a[0]); d.debts = d.debts!.filter(x => x !== i) }],

  // The other person's side of a loan: no account, only the link
  ['GET', new RegExp(`^/l/${ID}$`), ({ d, a }) => {
    const l = d.loans.find(x => x.link === a[0]) ?? no(404)
    return { ownerName: l.ownerName, person: l.person, dir: l.dir, amount: l.amount, date: l.date, note: l.note, status: l.status, phone: mask(l.phone) }
  }, true],
  ['POST', new RegExp(`^/l/${ID}/(otp|confirm|dispute)$`), ({ d, a, b }) => {
    const l = d.loans.find(x => x.link === a[0]) ?? no(404)
    if (l.status !== 'waiting') no(409, 'This loan has already been answered.')
    if (a[1] === 'otp') return issue(d, 'loan:' + l.id)
    if (a[1] === 'confirm') { check(d, 'loan:' + l.id, b.code); l.status = 'confirmed' }
    else {
      const reason = String(b.reason ?? '').trim(), note = String(b.note ?? '').trim()
      if (!reason || reason.length > 100 || note.length > 500) no(400, 'Say what is wrong.')
      l.status = 'disputed'; l.dispute = note ? `${reason} ${note}` : reason
    }
    l.answeredAt = iso()
  }, true],

  // Release settings and the owner's side of a claim
  ['GET', /^\/release$/, ({ d, me }) => ({ days: days(d, me.id), trusted: trusted(d, me.id) })],
  ['PUT', /^\/release$/, ({ d, me, b }) => {
    const ids = [...new Set<string>(b.trusted ?? [])]
    if (![7, 14, 30].includes(b.days)) no(400, 'Choose a waiting period of 7, 14 or 30 days.')
    if (ids.length < 2 || ids.length > 3) no(400, 'Pick 2 or 3 trusted people.')
    if (!ids.every(x => d.members.some(m => m.id === x && m.ownerId === me.id))) no(400, 'One of these people is not in your family list.')
    d.release[me.id] = { days: b.days, trusted: ids }
  }],
  ['GET', /^\/me\/claim$/, ({ d, me }) => {
    const c = openClaim(d, me)
    if (!c) return undefined
    const m = d.members.find(x => x.id === c.memberId)!
    return { id: c.id, stage: stage(c), claimantName: m.name, relation: m.relation, raisedAt: c.raisedAt, reviewAt: c.reviewAt, releaseAt: c.releaseAt, days: days(d, me.id) }
  }],
  ['POST', /^\/me\/claim\/cancel$/, ({ d, me }) => { (openClaim(d, me) ?? no(409, 'There is no open claim to cancel.')).status = 'cancelled' }],

  // A signed-in person seen as a family member, matched by mobile number
  ['GET', /^\/family$/, ({ d, me }) => d.members.filter(m => m.phone === me.phone).map(m => {
    const c = latest(d, m.ownerId)
    const released = !!c && stage(c) === 'released'
    return {
      memberId: m.id, relation: m.relation, ownerName: nameOf(d, m.ownerId), trusted: trusted(d, m.ownerId).includes(m.id), days: days(d, m.ownerId),
      claim: c ? { id: c.id, stage: stage(c), mine: c.memberId === m.id, raisedAt: c.raisedAt, reviewAt: c.reviewAt, releaseAt: c.releaseAt, paused: c.paused, needsMore: c.needsMore, agreed: c.agreed.includes(m.id), agreedCount: c.agreed.length, claimantName: d.members.find(x => x.id === c.memberId)!.name } : null,
      items: d.items.filter(i => i.ownerId === m.ownerId && i.access.some(x => x.id === m.id) && (i.who === 'now' || (released && i.who === 'after'))).sort((x, y) => y.at.localeCompare(x.at))
        .map(i => ({ id: i.id, tab: i.tab, kind: i.kind, sealed: i.sealed, who: i.who, body: i.body, fileName: i.fileName, fileType: i.fileType, hasFile: !!i.file, wrappedKey: i.access.find(x => x.id === m.id)?.wrappedKey ?? null })),
    }
  })],
  ['GET', new RegExp(`^/family/items/${ID}/file$`), ({ d, me, a }) => {
    const i = d.items.find(x => x.id === a[0] && x.file && x.access.some(acc => d.members.some(m => m.id === acc.id && m.phone === me.phone && m.ownerId === x.ownerId))) ?? no(404)
    const c = latest(d, i.ownerId)
    if (i.who !== 'now' && !(i.who === 'after' && c && stage(c) === 'released')) no(404)
    return bytes(i.file)
  }],
  ['POST', new RegExp(`^/family/${ID}/claim$`), ({ d, me, a, b }) => {
    const m = d.members.find(x => x.id === a[0] && x.phone === me.phone) ?? no(404)
    if (!isDate(b.dateOfDeath) || b.dateOfDeath > dateIn()) no(400, 'Enter the date of death. It cannot be in the future.')
    if (!b.certName || !b.certType || !b.cert) no(400, 'Attach the death certificate.')
    if (d.claims.some(c => c.ownerId === m.ownerId && c.status === 'open')) no(409, 'A claim for this person is already open.')
    const c: Claim = {
      id: id(), ownerId: m.ownerId, memberId: m.id, dateOfDeath: b.dateOfDeath, certName: b.certName, certType: b.certType, cert: fileOf(b.cert)!, raisedAt: iso(), reviewAt: iso(3),
      status: 'open', certVerified: false, needsMore: false, releaseAt: null, paused: false, approvals: [], documents: [],
      agreed: trusted(d, m.ownerId).includes(m.id) ? [m.id] : [], // reporting the death counts as agreeing
    }
    d.claims.push(c)
    return { id: c.id }
  }],
  ['POST', new RegExp(`^/family/claims/${ID}/document$`), ({ d, me, a, b }) => {
    const c = d.claims.find(x => x.id === a[0] && d.members.some(m => m.id === x.memberId && m.phone === me.phone)) ?? no(404)
    if (!c.needsMore || stage(c) !== 'review') no(409, 'Vault has not asked for another document.')
    if (!b.name || !b.type || !b.file) no(400, 'Attach the document.')
    c.documents.push({ id: d.n++, name: b.name, type: b.type, file: fileOf(b.file)! })
    c.needsMore = false
  }],
  ['POST', new RegExp(`^/family/claims/${ID}/agree$`), ({ d, me, a }) => {
    const c = d.claims.find(x => x.id === a[0]) ?? no(404)
    const m = d.members.find(x => x.ownerId === c.ownerId && x.phone === me.phone) ?? no(404)
    if (!trusted(d, c.ownerId).includes(m.id)) no(403)
    if (!['raised', 'review'].includes(stage(c))) no(409, 'This claim is no longer waiting for agreement.')
    if (!c.agreed.includes(m.id)) c.agreed.push(m.id)
  }],

  // Vault reviewers: the claim and the certificate, never the vault
  ['GET', /^\/review\/claims$/, ({ d, me }) => {
    if (!REVIEWERS.includes(me.phone)) no(403)
    return d.claims.filter(c => c.status === 'open').sort((x, y) => x.raisedAt.localeCompare(y.raisedAt)).map(c => {
      const m = d.members.find(x => x.id === c.memberId)!
      return {
        id: c.id, stage: stage(c), ownerName: nameOf(d, c.ownerId), claimantName: m.name, relation: m.relation, dateOfDeath: c.dateOfDeath, raisedAt: c.raisedAt, reviewAt: c.reviewAt,
        certName: c.certName, certType: c.certType, certVerified: c.certVerified, needsMore: c.needsMore, approvals: c.approvals.map(x => ({ reviewer: '+91 ' + mask(x.phone), at: x.at })),
        approvedByMe: c.approvals.some(x => x.phone === me.phone), documents: c.documents.map(({ file, ...doc }) => doc), agreedCount: c.agreed.length,
        trustedCount: trusted(d, c.ownerId).length, days: days(d, c.ownerId), releaseAt: c.releaseAt, paused: c.paused,
      }
    })
  }],
  ['GET', new RegExp(`^/review/claims/${ID}/certificate$`), c => bytes(reviewer(c).cert)],
  ['GET', new RegExp(`^/review/claims/${ID}/documents/${ID}$`), c => bytes(reviewer(c).documents.find(x => String(x.id) === c.a[1])?.file)],
  ['POST', new RegExp(`^/review/claims/${ID}/verify$`), c => {
    const x = reviewer(c)
    if (stage(x) !== 'review') no(409, 'This claim is not in review.')
    x.certVerified = !!c.b.ok; x.needsMore = !c.b.ok
  }],
  ['POST', new RegExp(`^/review/claims/${ID}/approve$`), c => {
    const x = reviewer(c)
    if (stage(x) !== 'review') no(409, 'This claim is not in review.')
    if (!x.certVerified) no(409, 'Verify the certificate first.')
    if (x.approvals.some(p => p.phone === c.me.phone)) no(409, 'The second approval must come from a different reviewer.')
    if (x.approvals.length === 1 && x.agreed.length < 2) no(409, 'Blocked until 2 trusted people agree.')
    x.approvals.push({ phone: c.me.phone, at: iso() })
    if (x.approvals.length === 2) x.releaseAt = iso(days(c.d, x.ownerId))
  }],
  ['POST', new RegExp(`^/review/claims/${ID}/pause$`), c => {
    const x = reviewer(c)
    if (stage(x) !== 'waiting') no(409, 'Only a claim in its waiting period can be paused.')
    x.paused = !!c.b.paused
  }],
  ['POST', new RegExp(`^/review/claims/${ID}/skip-wait$`), c => {
    const x = reviewer(c), st = stage(x)
    if (st === 'raised') x.reviewAt = iso()
    else if (st === 'waiting' && !x.paused) x.releaseAt = iso()
    else no(409, 'There is no wait to skip.')
  }],

  // Partner firms, and the client's answer
  ['GET', /^\/partner\/clients$/, ({ d, me }) => {
    const firm = PARTNERS[me.phone] ?? no(403)
    const from = dateIn(), to = dateIn(30)
    const near = (r: string | null) => r != null && r >= from && r <= to
    return {
      firm, clients: d.clients.filter(p => p.partnerPhone === me.phone).sort((x, y) => y.id - x.id).map(p => {
        // Until the person allows it, the firm is told nothing: not even whether the number uses Vault.
        const u = p.status === 'active' ? d.users.find(x => x.phone === p.phone) : undefined
        return { id: p.id, phone: p.phone, name: p.name ?? null, status: p.status === 'active' ? 'active' : 'invited', invitedAt: p.invitedAt, renewals: u ? d.items.filter(i => i.ownerId === u.id && near(i.reminder)).length + d.loans.filter(l => l.ownerId === u.id && near(l.reminder)).length : null,
          files: firmFiles(d, p).sort((x, y) => y.at.localeCompare(x.at)).map(i => ({ id: i.id, kind: i.kind, body: i.body, fileName: i.fileName, fileType: i.fileType, hasFile: !!i.file })) }
      }),
    }
  }],
  ['GET', new RegExp(`^/partner/clients/${ID}/files/${ID}$`), ({ d, me, a }) => {
    if (!PARTNERS[me.phone]) no(403)
    const row = d.clients.find(p => String(p.id) === a[0] && p.partnerPhone === me.phone) ?? no(404)
    return bytes((firmFiles(d, row).find(i => i.id === a[1]) ?? no(404)).file)
  }],
  ['POST', /^\/partner\/clients$/, ({ d, me, b }) => {
    if (!PARTNERS[me.phone]) no(403)
    const phones: string[] = Array.isArray(b.phones) ? b.phones : []
    if (!phones.length || phones.length > 200) no(400, 'Send between 1 and 200 mobile numbers.')
    const invalid = [...new Set(phones.filter(p => !isMobile(p) || p === me.phone))]
    const good = phones.filter(p => !invalid.includes(p))
    const have = d.clients.filter(p => p.partnerPhone === me.phone).map(p => p.phone)
    const fresh = [...new Set(good)].filter(p => !have.includes(p))
    d.clients.push(...fresh.map(phone => ({ id: d.n++, partnerPhone: me.phone, phone, status: 'invited', invitedAt: iso() })))
    return { added: fresh.length, invalid, already: good.length - fresh.length }
  }],
  ['PUT', new RegExp(`^/partner/clients/${ID}$`), ({ d, me, a, b }) => {
    if (!PARTNERS[me.phone]) no(403)
    const row = d.clients.find(p => String(p.id) === a[0] && p.partnerPhone === me.phone) ?? no(404)
    const name = String(b.name ?? '').trim()
    if (name.length > 60) no(400, 'Keep the name to 60 letters or fewer.')
    if (!isMobile(b.phone) || b.phone === me.phone) no(400, 'Enter a 10-digit Indian mobile number.')
    if (b.phone !== row.phone) {
      if (d.clients.some(p => p.partnerPhone === me.phone && p.phone === b.phone)) no(409, 'This number is already on your list.')
      // A new number is a new person, who has allowed nothing yet.
      row.phone = b.phone; row.status = 'invited'; row.invitedAt = iso(); row.files = []
    }
    row.name = name || null
  }],
  ['DELETE', new RegExp(`^/partner/clients/${ID}$`), ({ d, me, a }) => {
    if (!PARTNERS[me.phone]) no(403)
    const row = d.clients.find(p => String(p.id) === a[0] && p.partnerPhone === me.phone) ?? no(404)
    d.clients.splice(d.clients.indexOf(row), 1)
  }],
  ['GET', /^\/me\/partners$/, ({ d, me }) => d.clients.filter(p => p.phone === me.phone && PARTNERS[p.partnerPhone]).map(p => ({ id: p.id, firm: PARTNERS[p.partnerPhone], status: p.status, files: (p.files ?? []).filter(x => d.items.some(i => i.id === x)) }))],
  ['POST', new RegExp(`^/me/partners/${ID}$`), ({ d, me, a, b }) => {
    const row = d.clients.find(p => String(p.id) === a[0] && p.phone === me.phone) ?? no(404)
    row.status = b.allow ? 'active' : 'declined'
    if (!b.allow) row.files = [] // allowing again starts from nothing
  }],
  ['PUT', new RegExp(`^/me/partners/${ID}/files$`), ({ d, me, a, b }) => {
    const row = d.clients.find(p => String(p.id) === a[0] && p.phone === me.phone) ?? no(404)
    if (row.status !== 'active') no(409, 'Allow this firm first.')
    const ids: string[] = [...new Set<string>(b.items ?? [])], found = d.items.filter(i => i.ownerId === me.id && ids.includes(i.id))
    if (found.length !== ids.length) no(400, 'One of these files is not in your vault.')
    if (found.some(i => i.sealed)) no(400, 'A sealed file cannot be shared with a partner, because only you can open it.')
    row.files = ids
  }],
]

/** Answers one request the way the real API would. */
export async function handle(method: string, path: string, body: unknown, token: string): Promise<Response> {
  await new Promise(r => setTimeout(r, 120)) // a server is never instant; this keeps the "Saving…" states honest
  const d = load()
  const json = (data: unknown, status: number) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } })
  try {
    for (const [m, re, run, open] of routes) {
      const hit = m === method && re.exec(path)
      if (!hit) continue
      const me = d.users.find(u => u.id === d.sessions[token])
      if (!open && !me) return json(null, 401)
      if (method === 'DELETE' && path === '/auth/session') delete d.sessions[token]
      addMoney(d)
      addDebts(d)
      const out = run({ d, me: me!, b: (body ?? {}) as B, a: hit.slice(1).map(decodeURIComponent) })
      if (method !== 'GET') save()
      return out instanceof Uint8Array ? new Response(out as BodyInit) : out === undefined ? new Response(null, { status: 204 }) : json(out, 200)
    }
    return json(null, 404)
  } catch (e) {
    if (e instanceof Refuse) return json(e.data, e.status)
    throw e
  }
}

/** Puts the sample data back as it was on the first visit and signs everyone out. Light or dark mode is kept. */
export async function reset() {
  if (await restoreSession()) await signOut()
  for (const k of ['vault-sample-opened', 'vault-web-read', 'vault-your-name']) localStorage.removeItem(k)
  db = seed()
  save()
}
