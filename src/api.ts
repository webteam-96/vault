import type { KeyBundle, Keys, Wrapped } from './crypto'

// The session (token and unlocked keys) is kept in IndexedDB so a reload does not sign the owner out.
// The keys are stored as non-exportable CryptoKey objects: this origin can use them, nothing can read them out.
type Session = Keys & { token: string }

// The demo build (npm run build:demo) has no server: every call below is answered inside the browser by fake.ts.
export const DEMO = import.meta.env.VITE_DEMO === '1'
export const NO_SMS = DEMO ? '' : 'Development build: no SMS is sent.'
let token = ''
export let keys: Keys | undefined

const kv = <T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>) => new Promise<T>((resolve, reject) => {
  const open = indexedDB.open('vault', 1)
  open.onupgradeneeded = () => open.result.createObjectStore('kv')
  open.onerror = () => reject(open.error)
  open.onsuccess = () => {
    const r = run(open.result.transaction('kv', mode).objectStore('kv'))
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
  }
})

export async function startSession(k: Keys) {
  keys = k
  await kv('readwrite', s => s.put({ token, ...k } satisfies Session, 'session')).catch(() => {}) // private mode: stay signed in for this page only
}
export async function restoreSession(): Promise<boolean> {
  const saved = await kv<Session | undefined>('readonly', s => s.get('session')).catch(() => undefined)
  if (!saved) return false
  token = saved.token
  keys = { vaultKey: saved.vaultKey, privateKey: saved.privateKey }
  return true
}
async function forget() {
  const had = !!keys // the web application signs staff in without keys and must not clear the mobile app's saved session
  token = ''
  keys = undefined
  if (had) await kv('readwrite', s => s.delete('session')).catch(() => {})
}
export async function signOut() {
  await call('DELETE', '/auth/session').catch(() => {}) // even if the server cannot be reached, this device forgets
  await forget()
}

export class ApiError extends Error {
  constructor(public status: number, message: string, public triesLeft?: number) { super(message) }
}
const UNREACHABLE = 'Cannot reach Vault. Check your connection and try again.'
// Load the sample data with the page, not at the first tap: by then the connection, or an older deploy's file, may be gone.
if (import.meta.env.VITE_DEMO === '1') void import('./fake').catch(() => {}) // send() tries again and reports it

async function send(method: string, path: string, body?: unknown) {
  let r: Response
  try {
    r = import.meta.env.VITE_DEMO === '1' ? await (await import('./fake')).handle(method, path, body, token) : await fetch('/api' + path, {
      method,
      headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: 'Bearer ' + token } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    })
  } catch { throw new ApiError(0, UNREACHABLE) }
  if (r.ok) return r
  const data = await r.json().catch(() => null)
  if (r.status === 401) await forget()
  throw new ApiError(r.status, data?.error ?? data?.detail ?? (r.status === 401 ? 'Your session has ended. Sign in again.' : r.status >= 500 ? UNREACHABLE : 'Something went wrong. Try again.'), data?.triesLeft)
}
async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const r = await send(method, path, body)
  return (r.status === 204 ? undefined : await r.json()) as T
}

export const requestCode = (phone: string) => call<{ devCode?: string }>('POST', '/auth/otp', { phone })
export const verifyCode = async (phone: string, code: string) => {
  const d = await call<{ token: string; isNew: boolean; hasKeys: boolean }>('POST', '/auth/verify', { phone, code })
  token = d.token
  keys = undefined // they belonged to whoever was signed in before
  return d
}
export const putKeys = (bundle: KeyBundle) => call<void>('PUT', '/me/keys', bundle)
export const getKeys = () => call<KeyBundle>('GET', '/me/keys')

export type ApiMember = { id: string; name: string; relation: string; phone: string; joined: boolean; publicKey: JsonWebKey | null }
export type ApiAccess = { id: string; wrappedKey?: string | null }
export type ApiItem = {
  id: string; tab: 'family' | 'business'; kind: 'photo' | 'file' | 'note'; sealed: boolean; who: 'me' | 'now' | 'after'
  body: string; wrappedKey: string | null; reminder: string | null; fileName: string | null; fileType: string | null
  hasFile: boolean; members: { id: string; hasKey: boolean }[]
}
export type NewItem = Omit<ApiItem, 'id' | 'hasFile' | 'members'> & { members: ApiAccess[]; file: string | null }

export const getMembers = () => call<ApiMember[]>('GET', '/members')
export const inviteMember = (m: { name: string; relation: string; phone: string; yourName?: string }) => call<{ id: string }>('POST', '/members', m)
export const getItems = () => call<ApiItem[]>('GET', '/items')
export const addItem = (item: NewItem) => call<{ id: string }>('POST', '/items', item)
export const setAccess = (id: string, who: string, members: ApiAccess[]) => call<void>('PUT', `/items/${id}/access`, { who, members })
export const getFile = async (id: string) => new Uint8Array(await (await send('GET', `/items/${id}/file`)).arrayBuffer())
export const editItem = (id: string, e: { tab: string; body: string; reminder: string | null }) => call<void>('PUT', `/items/${id}`, e)
export const deleteItem = (id: string) => call<void>('DELETE', `/items/${id}`)
export const putPasswordCopy = (w: Wrapped) => call<void>('PUT', '/me/keys/password', w)

export type ApiLoan = {
  id: string; dir: 'lent' | 'borrowed'; person: string; phone: string; amount: number; date: string; note: string | null
  status: 'waiting' | 'confirmed' | 'disputed'; dispute: string | null; reminder: string | null; createdAt: string; answeredAt: string | null
  repaidAt: string | null
}
export type NewLoan = { dir: string; person: string; phone: string; amount: number; date: string; note: string; yourName: string }
export const getLoans = () => call<ApiLoan[]>('GET', '/loans')
export const recordLoan = (l: NewLoan) => call<{ id: string; link: string }>('POST', '/loans', l)
export const setLoanReminder = (id: string, reminder: string | null) => call<void>('PUT', `/loans/${id}/reminder`, { reminder })

/** Owed to a bank or company. `left` is what is still to pay; 0 means paid off. */
export type ApiBankLoan = {
  id: string; kind: string; lender: string; amount: number; left: number; emi: number | null; emiDay: number | null; rate: number | null
  start: string | null; end: string | null; last4: string | null; note: string | null; updatedAt: string; shared: string[]
}
export type NewBankLoan = Omit<ApiBankLoan, 'id' | 'updatedAt'>
export const getBankLoans = () => call<ApiBankLoan[]>('GET', '/bank-loans')
export const getFamilyBankLoans = () => call<{ memberId: string; items: ApiBankLoan[] }[]>('GET', '/bank-loans/family')
export const saveBankLoan = (l: NewBankLoan, id?: string) => call<{ id: string } | undefined>(id ? 'PUT' : 'POST', '/bank-loans' + (id ? '/' + id : ''), l)
export const deleteBankLoan = (id: string) => call<void>('DELETE', `/bank-loans/${id}`)

export type ApiInvestment = { id: string; kind: string; name: string; invested: number; value: number | null; date: string | null; quantity: string | null; note: string | null; updatedAt: string; shared: string[] }
export type NewInvestment = Omit<ApiInvestment, 'id' | 'updatedAt'>
export const getInvestments = () => call<ApiInvestment[]>('GET', '/investments')
/** What this person's family members chose to show them. */
export const getFamilyInvestments = () => call<{ memberId: string; items: ApiInvestment[] }[]>('GET', '/investments/family')
export const saveInvestment = (i: NewInvestment, id?: string) => call<{ id: string } | undefined>(id ? 'PUT' : 'POST', '/investments' + (id ? '/' + id : ''), i)
export const deleteInvestment = (id: string) => call<void>('DELETE', `/investments/${id}`)

// The other person's side: no session, only the link.
export type LinkLoan = { ownerName: string; person: string; dir: 'lent' | 'borrowed'; amount: number; date: string; note: string | null; status: ApiLoan['status']; phone: string }
const l = (link: string) => '/l/' + encodeURIComponent(link)
export const getLinkLoan = (link: string) => call<LinkLoan>('GET', l(link))
export const linkCode = (link: string) => call<{ devCode?: string }>('POST', l(link) + '/otp')
export const linkConfirm = (link: string, code: string) => call<void>('POST', l(link) + '/confirm', { code })
export const linkDispute = (link: string, reason: string, note: string) => call<void>('POST', l(link) + '/dispute', { reason, note })

// Phase 5: release settings, claims, family view, review
export type Stage = 'raised' | 'review' | 'waiting' | 'released' | 'cancelled'
export const putName = (name: string) => call<void>('PUT', '/me/name', { name })
/** A small square JPEG in base64, or null to remove it. */
export const putPhoto = (photo: string | null) => call<void>('PUT', '/me/photo', { photo })
export const getMe = () => call<{ phone: string; hasKeys: boolean; name: string | null; photo: string | null; isReviewer: boolean; partnerFirm: string | null }>('GET', '/me')
export const getRelease = () => call<{ days: number; trusted: string[] }>('GET', '/release')
export const putRelease = (days: number, trusted: string[]) => call<void>('PUT', '/release', { days, trusted })
export type OwnerAlert = { id: string; stage: Stage; claimantName: string; relation: string; raisedAt: string; reviewAt: string; releaseAt: string | null; days: number }
export const getMyClaim = () => call<OwnerAlert | undefined>('GET', '/me/claim')
export const cancelMyClaim = () => call<void>('POST', '/me/claim/cancel')

export type ApiFamilyClaim = { id: string; stage: Stage; mine: boolean; agreed: boolean; agreedCount: number; claimantName: string; raisedAt: string; reviewAt: string; releaseAt: string | null; paused: boolean; needsMore: boolean }
export type ApiFamilyItem = Pick<ApiItem, 'id' | 'tab' | 'kind' | 'sealed' | 'who' | 'body' | 'wrappedKey' | 'fileName' | 'fileType' | 'hasFile'>
export type ApiFamily = { memberId: string; relation: string; ownerName: string; trusted: boolean; days: number; claim: ApiFamilyClaim | null; items: ApiFamilyItem[] }
export const getFamily = () => call<ApiFamily[]>('GET', '/family')
export const getFamilyFile = async (id: string) => new Uint8Array(await (await send('GET', `/family/items/${id}/file`)).arrayBuffer())
export const raiseClaim = (memberId: string, c: { dateOfDeath: string; certName: string; certType: string; cert: string }) => call<{ id: string }>('POST', `/family/${memberId}/claim`, c)
export const agreeClaim = (id: string) => call<void>('POST', `/family/claims/${id}/agree`)

export type ReviewClaim = {
  id: string; stage: Stage; ownerName: string; claimantName: string; relation: string; dateOfDeath: string; raisedAt: string; reviewAt: string
  certName: string; certType: string; certVerified: boolean; needsMore: boolean; approvals: { reviewer: string; at: string }[]; approvedByMe: boolean
  agreedCount: number; trustedCount: number; days: number; releaseAt: string | null; paused: boolean
  documents: { id: number; name: string; type: string }[]
}
const rc = (id: string) => `/review/claims/${id}`
export const getReviewClaims = () => call<ReviewClaim[]>('GET', '/review/claims')
export const getCertificate = async (id: string) => new Uint8Array(await (await send('GET', rc(id) + '/certificate')).arrayBuffer())
export const verifyCertificate = (id: string, ok: boolean) => call<void>('POST', rc(id) + '/verify', { ok })
export const approveClaim = (id: string) => call<void>('POST', rc(id) + '/approve')
export const pauseClaim = (id: string, paused: boolean) => call<void>('POST', rc(id) + '/pause', { paused })
export const skipWait = (id: string) => call<void>('POST', rc(id) + '/skip-wait')

// Phase 6 and leftovers: partner firms, loan repaid and delete, delete account, one more claim document
export const setLoanRepaid = (id: string, repaid: boolean) => call<void>('PUT', `/loans/${id}/repaid`, { repaid })
export const deleteLoan = (id: string) => call<void>('DELETE', `/loans/${id}`)
export const requestDeleteCode = () => call<{ devCode?: string }>('POST', '/me/delete-code')
export const deleteAccount = (code: string) => call<void>('POST', '/me/delete', { code })
export const addClaimDocument = (id: string, d: { name: string; type: string; file: string }) => call<void>('POST', `/family/claims/${id}/document`, d)
export const getClaimDocument = async (id: string, docId: number) => new Uint8Array(await (await send('GET', `${rc(id)}/documents/${docId}`)).arrayBuffer())
export type PartnerAsk = { id: number; firm: string; status: 'invited' | 'active' | 'declined'; files: string[] }
export const getMyPartners = () => call<PartnerAsk[]>('GET', '/me/partners')
export const answerPartner = (id: number, allow: boolean) => call<void>('POST', `/me/partners/${id}`, { allow })
/** The full list of files this firm may open. */
export const sharePartnerFiles = (id: number, items: string[]) => call<void>('PUT', `/me/partners/${id}/files`, { items })
export type PartnerFile = Pick<ApiItem, 'id' | 'kind' | 'body' | 'fileName' | 'fileType' | 'hasFile'>
export const getPartnerFile = async (id: number, itemId: string) => new Uint8Array(await (await send('GET', `/partner/clients/${id}/files/${itemId}`)).arrayBuffer())
export type PartnerData = { firm: string; clients: { id: number; phone: string; name: string | null; status: 'invited' | 'active'; invitedAt: string; renewals: number | null; files: PartnerFile[] }[] }
export const getPartnerClients = () => call<PartnerData>('GET', '/partner/clients')
export const invitePartnerClients = (phones: string[]) => call<{ added: number; invalid: string[]; already: number }>('POST', '/partner/clients', { phones })
export const editPartnerClient = (id: number, name: string, phone: string) => call<void>('PUT', `/partner/clients/${id}`, { name, phone })
export const removePartnerClient = (id: number) => call<void>('DELETE', `/partner/clients/${id}`)
