import { useEffect, useRef, useState, type ReactNode } from 'react'
import { day, fmt } from './store'
import * as api from './api'
import { Field, Icon, Otp } from './ui'

const when = (utc?: string | null) => (utc ? fmt(day(utc)) : '')
type Me = { phone: string; isReviewer: boolean }

// Staff sign in with their mobile number, like everyone else. The server decides who is a reviewer.
// ponytail: the staff session lives in memory only, so a reload signs the reviewer out.
function StaffSignIn({ onDone }: { onDone: (me: Me) => void }) {
  const [phone, setPhone] = useState('')
  const [devCode, setDevCode] = useState<string>()
  const [sent, setSent] = useState(false)
  const [err, setErr] = useState('')
  const send = async () => {
    setErr('')
    try { setDevCode((await api.requestCode(phone)).devCode); setSent(true) } catch (e) { setErr((e as Error).message) }
  }
  return (
    <div className="staff">
      <h1>Reviewer sign-in</h1>
      <form className="stack" onSubmit={e => { e.preventDefault(); send() }}>
        <Field label="Your staff mobile number">
          <span className="prefixed"><b>+91</b>
            <input type="tel" inputMode="numeric" required pattern="[6-9][0-9]{9}" maxLength={10} title="A 10-digit Indian mobile number" value={phone} disabled={sent} onChange={e => setPhone(e.target.value.replace(/\D/g, ''))} />
          </span>
        </Field>
        {!sent && <button className="btn">Send code</button>}
      </form>
      <p role="alert" className="err">{err}</p>
      {sent && <Otp to={'+91 ' + phone} label="Sign in" onResend={send} hint={devCode && <>Development build: no SMS is sent. Your code is <b>{devCode}</b>.</>}
        verify={async code => { await api.verifyCode(phone, code); onDone(await api.getMe()) }} />}
    </div>
  )
}

function Certificate({ c }: { c: api.ReviewClaim }) {
  const [url, setUrl] = useState('')
  const [err, setErr] = useState('')
  useEffect(() => () => { if (url) URL.revokeObjectURL(url) }, [url])
  const load = async () => {
    setErr('')
    try { setUrl(URL.createObjectURL(new Blob([await api.getCertificate(c.id) as BlobPart], { type: c.certType }))) } catch (e) { setErr((e as Error).message) }
  }
  return (
    <div className="cert">
      <b>Certificate of death</b>
      <dl><div><dt>Name</dt><dd>{c.ownerName}</dd></div><div><dt>Date of death</dt><dd>{fmt(c.dateOfDeath)}</dd></div><div><dt>File</dt><dd>{c.certName}</dd></div></dl>
      {!url ? <button className="btn ghost" onClick={load}>Open the certificate</button>
        : c.certType.startsWith('image/') ? <img src={url} alt={'Death certificate for ' + c.ownerName} />
        : <a className="btn ghost" href={url} target="_blank" rel="noreferrer">Open {c.certName} in a new tab</a>}
      <p role="alert" className="err">{err}</p>
    </div>
  )
}

function ClaimCard({ c, reload }: { c: api.ReviewClaim; reload: () => Promise<void> }) {
  const dlg = useRef<HTMLDialogElement>(null)
  const [err, setErr] = useState('')
  const act = async (f: () => Promise<void>) => { setErr(''); try { await f(); await reload() } catch (e) { setErr((e as Error).message) } }
  const nth = c.approvals.length === 0 ? 'first' : 'second'
  const blocked =
    !c.certVerified ? 'Verify the certificate first.'
    : c.approvedByMe ? 'The second approval must come from a different reviewer.'
    : c.approvals.length === 1 && c.agreedCount < 2 ? 'Blocked until 2 trusted people agree.'
    : ''
  const checks: [string, boolean, string][] = [
    ['Certificate verified', c.certVerified, c.needsMore ? 'One more document requested from the family' : c.certVerified ? 'Marked as verified by a reviewer' : 'Not checked yet'],
    ['Claimant named by the owner', true, `${c.claimantName}, ${c.relation.toLowerCase()}`],
    ['Owner alerted, no response', true, `Alerted in the app on ${when(c.raisedAt)}`],
    ['Trusted people agreed', c.agreedCount >= 2, c.trustedCount < 2 ? 'The owner picked no trusted people. Escalate to Vault support.' : `${Math.min(2, c.agreedCount)} of 2 have agreed`],
  ]
  const skip = import.meta.env.DEV && <button className="btn ghost" onClick={() => act(() => api.skipWait(c.id))}>Development only: skip the wait</button>
  return (
    <article className="claim">
      {c.stage === 'raised' ? <>
        <p><b>{c.claimantName}</b> ({c.relation.toLowerCase()}) reported the death of <b>{c.ownerName}</b> on {when(c.raisedAt)}.</p>
        <p className="hint">The owner has been alerted and can cancel until {when(c.reviewAt)}. Review opens after that.</p>
        {skip}
      </> : c.stage === 'review' ? (
        <div className="review">
          <section aria-label="Death certificate">
            <Certificate c={c} />
            <div className="pair">
              <button className="btn" disabled={c.certVerified} onClick={() => act(() => api.verifyCertificate(c.id, true))}>{c.certVerified ? 'Certificate verified' : 'Mark as verified'}</button>
              <button className="btn ghost" disabled={c.certVerified || c.needsMore} onClick={() => act(() => api.verifyCertificate(c.id, false))}>Ask for one more document</button>
            </div>
          </section>
          <section aria-label="Checks and approval">
            <p className="privacy"><Icon n="lock" size={18} />You see the claim, never what is inside the vault.</p>
            <ul className="checks">
              {checks.map(([t, ok, sub]) => <li key={t} className={ok ? 'ok' : ''}><Icon n={ok ? 'check' : 'clock'} size={18} /><span><b>{t}</b><small>{sub}</small></span></li>)}
            </ul>
            <p>Approvals: {c.approvals.length} of 2{c.approvals.length ? ` (${c.approvals.map(a => a.reviewer).join(', ')})` : ''}</p>
            <button className="btn" disabled={!!blocked} onClick={() => dlg.current?.showModal()}>Give the {nth} approval</button>
            <p className="hint" aria-live="polite">{blocked}</p>
          </section>
          <dialog ref={dlg}>
            <form method="dialog">
              <h2>Give the {nth} approval?</h2>
              <p>You confirm that this claim for {c.ownerName} passes every check. {nth === 'second' ? `Release will be scheduled ${c.days} days from now.` : 'A second reviewer must also approve.'}</p>
              <div className="pair"><button className="btn ghost" value="no">Not yet</button><button className="btn" value="yes" onClick={() => act(() => api.approveClaim(c.id))}>Approve</button></div>
            </form>
          </dialog>
        </div>
      ) : <>
        <p className="banner"><Icon n="check" /><span><b>Approved for {c.ownerName} by {c.approvals.map(a => a.reviewer).join(' and ')}.</b> {c.stage === 'released' ? 'Items have been released.' : `Release is scheduled for ${when(c.releaseAt)}, the end of the ${c.days}-day waiting period.`}{c.paused ? ' Release is paused.' : ''}</span></p>
        {c.stage === 'waiting' && <div className="pair">
          <button className="btn ghost" onClick={() => act(() => api.pauseClaim(c.id, !c.paused))}>{c.paused ? 'Lift the pause' : 'Pause release (dispute or court order)'}</button>
          {!c.paused && skip}
        </div>}
      </>}
      <p role="alert" className="err">{err}</p>
    </article>
  )
}

function Shell({ me, onOut, children }: { me?: Me; onOut: () => void; children: ReactNode }) {
  return (
    <div className="web">
      <header className="webbar">
        <b>Vault review</b>
        {me && <span>Signed in as +91 {me.phone} <button className="btn ghost small" onClick={onOut}>Sign out</button></span>}
      </header>
      <main>{children}</main>
    </div>
  )
}

export function Review() {
  const [me, setMe] = useState<Me>()
  const [claims, setClaims] = useState<api.ReviewClaim[]>()
  const [err, setErr] = useState('')
  const reload = async () => { try { setClaims(await api.getReviewClaims()); setErr('') } catch (e) { setErr((e as Error).message) } }
  useEffect(() => { if (me?.isReviewer) reload() }, [me])
  const out = async () => { await api.signOut(); setMe(undefined); setClaims(undefined) }
  if (!me) return <Shell onOut={out}><StaffSignIn onDone={setMe} /></Shell>
  if (!me.isReviewer) return <Shell me={me} onOut={out}><h1>Claim review</h1><p className="banner bad"><Icon n="alert" /><span><b>This number is not a Vault reviewer.</b> Sign out and use your staff number.</span></p></Shell>
  return (
    <Shell me={me} onOut={out}>
      <h1>Claim review</h1>
      <p role="alert" className="err">{err}</p>
      {!claims ? <p className="empty">Loading claims…</p>
        : claims.length === 0 ? <p className="empty">No claims are waiting for review.</p>
        : claims.map(c => <ClaimCard key={c.id} c={c} reload={reload} />)}
      {claims && <button className="textlink" onClick={reload}>Check for new claims</button>}
    </Shell>
  )
}

type Client = { phone: string; name: string; status: 'Active' | 'Invited'; renewals: number }
const CLIENTS: Client[] = [
  { phone: '9822011000', name: 'Mahesh Joshi', status: 'Active', renewals: 2 },
  { phone: '9819912345', name: 'Dinesh Patel', status: 'Active', renewals: 0 },
  { phone: '9833344556', name: 'Meera Iyer', status: 'Active', renewals: 1 },
  { phone: '9820055667', name: 'Harish Kulkarni', status: 'Invited', renewals: 0 },
  { phone: '9890011223', name: 'Prakash Rao', status: 'Invited', renewals: 0 },
]

export function Partner() {
  const [clients, setClients] = useState(CLIENTS)
  const [msg, setMsg] = useState('')
  const invite = (text: string) => {
    const all = text.split(/[\s,;]+/).filter(Boolean)
    const good = [...new Set(all.filter(n => /^[6-9]\d{9}$/.test(n) && !clients.some(c => c.phone === n)))]
    const bad = all.filter(n => !/^[6-9]\d{9}$/.test(n))
    const dupes = all.length - good.length - bad.length
    setClients(c => [...good.map(phone => ({ phone, name: 'Not joined yet', status: 'Invited' as const, renewals: 0 })), ...c])
    setMsg(`${good.length} ${good.length === 1 ? 'invite' : 'invites'} sent.` + (bad.length ? ` Not valid mobile numbers: ${bad.join(', ')}.` : '') + (dupes ? ` ${dupes} already invited.` : ''))
  }
  const active = clients.filter(c => c.status === 'Active')
  return (
    <div className="web">
      <header className="webbar"><b>Vault for partners</b><span>Mehta and Rao, Chartered Accountants</span></header>
      <main>
        <h1>Partner dashboard</h1>
        <p className="privacy"><Icon n="lock" size={18} />You see who has joined and which renewals are due, never what is inside a vault.</p>
        <dl className="stats">
          <div><dt>Clients invited</dt><dd>{clients.length}</dd></div>
          <div><dt>Clients active</dt><dd>{active.length}</dd></div>
          <div><dt>Renewals due in 30 days</dt><dd>{active.reduce((a, c) => a + c.renewals, 0)}</dd></div>
        </dl>
        <div className="review">
          <section aria-label="Clients">
            <div className="tablewrap">
              <table>
                <thead><tr><th>Client</th><th>Mobile</th><th>Status</th><th>Renewals due</th></tr></thead>
                <tbody>{clients.map(c => <tr key={c.phone}><td>{c.name}</td><td>{c.phone}</td><td><span className={'pill ' + (c.status === 'Active' ? 'confirmed' : 'waiting')}>{c.status}</span></td><td>{c.status === 'Active' ? c.renewals : ''}</td></tr>)}</tbody>
              </table>
            </div>
          </section>
          <section aria-label="Invite clients">
            <form className="stack" onSubmit={e => { e.preventDefault(); const t = e.currentTarget.elements.namedItem('phones') as HTMLTextAreaElement; invite(t.value); t.value = '' }}>
              <label className="field"><span>Invite clients</span>
                <textarea name="phones" rows={5} required placeholder={'9820012345\n9833398765'} />
                <small>Paste mobile numbers, one per line or separated by commas.</small>
              </label>
              <button className="btn">Send invites</button>
              <p role="status" className="hint">{msg}</p>
            </form>
          </section>
        </div>
      </main>
    </div>
  )
}
