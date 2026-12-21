import { useEffect, useRef, useState, type ReactNode } from 'react'
import { day, fmt } from './store'
import * as api from './api'
import { DarkSwitch, Field, Icon, Otp, Seal } from './ui'

const when = (utc?: string | null) => (utc ? fmt(day(utc)) : '')
type Me = { phone: string; isReviewer: boolean; partnerFirm: string | null }

// Staff sign in with their mobile number, like everyone else. The server decides who is a reviewer.
// ponytail: the staff session lives in memory only, so a reload signs the reviewer out.
const PITCH = {
  review: ['Every claim gets two careful reviews.', ['You see the claim and the certificate, never what is inside a vault.', 'Two different reviewers must approve.', 'Nothing is released until the waiting period the owner chose has passed.']],
  partner: ['Know which of your clients are covered.', ['Each client chooses whether you can see them.', 'You see how many renewals are due, never the papers.', 'Inviting a client takes only their mobile number.']],
} as const

function StaffSignIn({ title, kind, onDone }: { title: string; kind: keyof typeof PITCH; onDone: (me: Me) => void }) {
  const [phone, setPhone] = useState('')
  const [devCode, setDevCode] = useState<string>()
  const [sent, setSent] = useState(false)
  const [err, setErr] = useState('')
  const send = async () => {
    setErr('')
    try { setDevCode((await api.requestCode(phone)).devCode); setSent(true) } catch (e) { setErr((e as Error).message) }
  }
  return (
    <div className="signin">
    <aside className="pitch">
      <Seal size={72} />
      <p className="pitchline">{PITCH[kind][0]}</p>
      <ul>{PITCH[kind][1].map(t => <li key={t}><Icon n="check" size={18} />{t}</li>)}</ul>
    </aside>
    <div className="staff">
      <h1>{title}</h1>
      <form className="stack" onSubmit={e => { e.preventDefault(); send() }}>
        <Field label="Your registered mobile number">
          <span className="prefixed"><b>+91</b>
            <input type="tel" inputMode="numeric" required pattern="[6-9][0-9]{9}" maxLength={10} title="A 10-digit Indian mobile number" value={phone} disabled={sent} onChange={e => setPhone(e.target.value.replace(/\D/g, ''))} />
          </span>
        </Field>
        {!sent && <button className="btn">Send code</button>}
      </form>
      <p role="alert" className="err">{err}</p>
      {sent && <Otp to={'+91 ' + phone} label="Sign in" onResend={send} hint={devCode && <>{api.NO_SMS} Your code is <b>{devCode}</b>.</>}
        verify={async code => { await api.verifyCode(phone, code); onDone(await api.getMe()) }} />}
      <a className="textlink quiet" href={kind === 'review' ? '#/partner' : '#/review'}>{kind === 'review' ? 'From a partner firm? Sign in here' : 'A Vault reviewer? Sign in here'}</a>
    </div>
    </div>
  )
}

function Viewer({ label, name, type, load }: { label: string; name: string; type: string; load: () => Promise<Uint8Array> }) {
  const [url, setUrl] = useState('')
  const [err, setErr] = useState('')
  useEffect(() => () => { if (url) URL.revokeObjectURL(url) }, [url])
  const open = async () => {
    setErr('')
    try { setUrl(URL.createObjectURL(new Blob([await load() as BlobPart], { type }))) } catch (e) { setErr((e as Error).message) }
  }
  return (
    <>
      {!url ? <button className="btn ghost" onClick={open}>{label}</button>
        : type.startsWith('image/') ? <img src={url} alt={name} />
        : <a className="btn ghost" href={url} target="_blank" rel="noreferrer">Open {name} in a new tab</a>}
      <p role="alert" className="err">{err}</p>
    </>
  )
}

function Certificate({ c }: { c: api.ReviewClaim }) {
  return (
    <div className="cert">
      <b>Certificate of death</b>
      <dl><div><dt>Name</dt><dd>{c.ownerName}</dd></div><div><dt>Date of death</dt><dd>{fmt(c.dateOfDeath)}</dd></div><div><dt>File</dt><dd>{c.certName}</dd></div></dl>
      <Viewer label="Open the certificate" name={'Death certificate for ' + c.ownerName} type={c.certType} load={() => api.getCertificate(c.id)} />
      {c.documents.map(d => <Viewer key={d.id} label={'Open the extra document: ' + d.name} name={d.name} type={d.type} load={() => api.getClaimDocument(c.id, d.id)} />)}
    </div>
  )
}

// the review list holds open claims only, so a cancelled claim never reaches these
const STAGES: string[] = ['raised', 'review', 'waiting', 'released']
const NEEDS_YOU = ['review', 'raised', 'waiting', 'released']
const STAGE_NAME: Record<string, string> = { raised: 'Reported', review: 'In review', waiting: 'Waiting period', released: 'Released' }
const STAGE_PILL: Record<string, string> = { raised: 'waiting', review: 'info', waiting: 'waiting', released: 'confirmed' }
const phone = (p: string) => `+91 ${p.slice(0, 5)} ${p.slice(5)}`
const initials = (name: string) => name.split(/\s+/).map(w => w[0]).filter(c => /[a-z]/i.test(c ?? '')).slice(0, 2).join('').toUpperCase()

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
    ['Certificate verified', c.certVerified, c.needsMore ? 'One more document requested from the family' : c.certVerified ? 'Marked as verified by a reviewer' : c.documents.length ? 'The family sent one more document. Check again.' : 'Not checked yet'],
    ['Claimant named by the owner', true, `${c.claimantName}, ${c.relation.toLowerCase()}`],
    ['Owner alerted, no response', true, `Alerted in the app on ${when(c.raisedAt)}`],
    ['Trusted people agreed', c.agreedCount >= 2, c.trustedCount < 2 ? 'The owner picked no trusted people. Escalate to Vault support.' : `${Math.min(2, c.agreedCount)} of 2 have agreed`],
  ]
  const skip = (import.meta.env.DEV || api.DEMO) && <button className="btn ghost" onClick={() => act(() => api.skipWait(c.id))}>{api.DEMO ? 'Skip the wait' : 'Development only: skip the wait'}</button>
  return (
    <details className="claim" open={c.stage === 'review'}>
      <summary>
      <header className="claimhead">
        <span className="initials">{initials(c.ownerName)}</span>
        <span className="grow"><h2>{c.ownerName}</h2><small>Death reported by {c.claimantName} ({c.relation.toLowerCase()}) on {when(c.raisedAt)}</small></span>
        <span className={'pill ' + STAGE_PILL[c.stage]}>{STAGE_NAME[c.stage]}{c.paused ? ', paused' : ''}</span>
        <Icon n="next" size={20} />
      </header>
      <ol className="track" aria-label="Progress of this claim">
        {STAGES.map((st, i) => <li key={st} className={i < STAGES.indexOf(c.stage) ? 'done' : st === c.stage ? 'now' : ''} aria-current={st === c.stage ? 'step' : undefined}>{STAGE_NAME[st]}</li>)}
      </ol>
      </summary>
      <div className="claimbody">
      {c.stage === 'raised' ? <>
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
      </div>
    </details>
  )
}

function Shell({ title = 'Vault review', me, onOut, children }: { title?: string; me?: Me; onOut: () => void; children: ReactNode }) {
  return (
    <div className="web">
      <header className="webbar">
        <span className="brandmark"><Seal size={36} /><b>{title}</b></span>
        <span><label className="themesw">Dark mode <DarkSwitch /></label>{me && <><span className="who"><Icon n="lock" size={15} />{phone(me.phone)}</span><button className="btn ghost small" onClick={onOut}>Sign out</button></>}</span>
      </header>
      <main>{children}</main>
    </div>
  )
}

export function Review() {
  const [me, setMe] = useState<Me>()
  const [claims, setClaims] = useState<api.ReviewClaim[]>()
  const [err, setErr] = useState('')
  const [stage, setStage] = useState('') // '' shows every stage
  const [q, setQ] = useState('')
  const reload = async () => { try { setClaims(await api.getReviewClaims()); setErr('') } catch (e) { setErr((e as Error).message) } }
  useEffect(() => { if (me?.isReviewer) reload() }, [me])
  const out = async () => { await api.signOut(); setMe(undefined); setClaims(undefined) }
  if (!me) return <Shell onOut={out}><StaffSignIn title="Reviewer sign-in" kind="review" onDone={setMe} /></Shell>
  if (!me.isReviewer) return <Shell me={me} onOut={out}><h1>Claim review</h1><p className="banner bad"><Icon n="alert" /><span><b>This number is not a Vault reviewer.</b> Sign out and use your staff number.</span></p></Shell>
  // Claims a reviewer can act on come first; finished ones last.
  const shown = (claims ?? []).filter(c => (!stage || c.stage === stage) && c.ownerName.toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => NEEDS_YOU.indexOf(a.stage) - NEEDS_YOU.indexOf(b.stage))
  return (
    <Shell me={me} onOut={out}>
      <div className="pagehead"><h1>Claim review</h1>{claims && <button className="btn ghost small" onClick={reload}>Check for new claims</button>}</div>
      {claims && claims.length > 0 && <>
        <div className="stats" role="group" aria-label="Show one stage">
          {STAGES.map(st => <button key={st} aria-pressed={stage === st} onClick={() => setStage(stage === st ? '' : st)}><span>{STAGE_NAME[st]}</span><b>{claims.filter(c => c.stage === st).length}</b></button>)}
        </div>
        <div className="toolbar">
          <label className="search"><Icon n="search" size={18} /><input type="search" placeholder="Search by name" aria-label="Search claims by name" value={q} onChange={e => setQ(e.target.value)} /></label>
          <span className="hint">{shown.length} of {claims.length} claims{stage ? ', ' + STAGE_NAME[stage].toLowerCase() : ', the ones that need you first'}</span>
          {(stage || q) && <button className="btn ghost small" onClick={() => { setStage(''); setQ('') }}>Show all</button>}
        </div>
      </>}
      <p role="alert" className="err">{err}</p>
      {!claims ? <p className="empty">Loading claims…</p>
        : claims.length === 0 ? <p className="empty">No claims are waiting for review.</p>
        : shown.length === 0 ? <p className="empty">No claim matches. Clear the search or choose another stage.</p>
        : shown.map(c => <ClaimCard key={c.id} c={c} reload={reload} />)}
    </Shell>
  )
}

export function Partner() {
  const [me, setMe] = useState<Me>()
  const [data, setData] = useState<api.PartnerData>()
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  const [show, setShow] = useState<'all' | 'active' | 'due'>('all')
  const [q, setQ] = useState('')
  const reload = async () => { try { setData(await api.getPartnerClients()); setErr('') } catch (e) { setErr((e as Error).message) } }
  useEffect(() => { if (me?.partnerFirm) reload() }, [me])
  const out = async () => { await api.signOut(); setMe(undefined); setData(undefined); setMsg('') }
  const T = 'Vault for partners'
  if (!me) return <Shell title={T} onOut={out}><StaffSignIn title="Partner sign-in" kind="partner" onDone={setMe} /></Shell>
  if (!me.partnerFirm) return <Shell title={T} me={me} onOut={out}><h1>Partner dashboard</h1><p className="banner bad"><Icon n="alert" /><span><b>This number is not a Vault partner.</b> Sign out and use your firm's registered number.</span></p></Shell>
  const invite = async (text: string) => {
    setErr(''); setMsg('')
    const phones = text.split(/[\s,;]+/).filter(Boolean)
    if (!phones.length) return
    try {
      const r = await api.invitePartnerClients(phones)
      setMsg(`${r.added} ${r.added === 1 ? 'client' : 'clients'} added.` + (r.invalid.length ? ` Not accepted: ${r.invalid.join(', ')}.` : '') + (r.already ? ` ${r.already} already on your list.` : ''))
      await reload()
    } catch (e) { setErr((e as Error).message) }
  }
  const clients = data?.clients ?? []
  const active = clients.filter(c => c.status === 'active')
  const due = active.filter(c => (c.renewals ?? 0) > 0)
  const rank = (c: typeof clients[number]) => (c.status === 'active' ? 1000 + (c.renewals ?? 0) : 0)
  const shown = (show === 'active' ? active : show === 'due' ? due : clients).filter(c => c.phone.includes(q.replace(/\D/g, ''))).sort((a, b) => rank(b) - rank(a))
  return (
    <Shell title={T} me={me} onOut={out}>
      <div className="pagehead"><h1>{me.partnerFirm}</h1>{data && <button className="btn ghost small" onClick={reload}>Refresh</button>}</div>
      <p className="privacy"><Icon n="lock" size={18} />You see who has allowed you and how many renewals are due, never what is inside a vault.</p>
      <div className="stats" role="group" aria-label="Show a group of clients">
        <button aria-pressed={show === 'all'} onClick={() => setShow('all')}><span>Clients invited</span><b>{clients.length}</b></button>
        <button aria-pressed={show === 'active'} onClick={() => setShow('active')}><span>Clients active</span><b>{active.length}</b></button>
        <button aria-pressed={show === 'due'} onClick={() => setShow('due')}><span>Renewals due in 30 days</span><b>{active.reduce((a, c) => a + (c.renewals ?? 0), 0)}</b></button>
      </div>
      <div className="review">
        <section aria-label="Clients">
          {clients.length > 0 && <div className="toolbar">
            <label className="search"><Icon n="search" size={18} /><input type="search" inputMode="numeric" placeholder="Search by mobile number" aria-label="Search clients by mobile number" value={q} onChange={e => setQ(e.target.value)} /></label>
            <span className="hint">{shown.length} of {clients.length} clients</span>
          </div>}
          {!data ? <p className="empty">Loading clients…</p> : clients.length === 0 ? <p className="empty">No clients yet. Add their mobile numbers to start.</p>
            : shown.length === 0 ? <p className="empty">No client matches. Clear the search or choose another group.</p> : (
            <div className="tablewrap">
              <table>
                <thead><tr><th>Mobile</th><th>Status</th><th>Invited</th><th>Renewals</th></tr></thead>
                <tbody>{shown.map(c => <tr key={c.phone}><td><span className="initials">{c.phone.slice(-2)}</span>{phone(c.phone)}</td><td><span className={'pill ' + (c.status === 'active' ? 'confirmed' : 'waiting')}>{c.status === 'active' ? 'Active' : 'Invited'}</span></td><td>{when(c.invitedAt)}</td><td>{c.status !== 'active' ? <small>Not shared yet</small> : c.renewals ? <span className="pill info">{c.renewals} due</span> : <small>None due</small>}</td></tr>)}</tbody>
              </table>
            </div>
          )}
        </section>
        <section aria-label="Invite clients" className="panel">
          <form className="stack" onSubmit={async e => { e.preventDefault(); const t = e.currentTarget.elements.namedItem('phones') as HTMLTextAreaElement; await invite(t.value); t.value = '' }}>
            <label className="field"><span>Invite clients</span>
              <textarea name="phones" rows={5} required placeholder={'9820012345\n9833398765'} />
              <small>Paste mobile numbers, one per line or separated by commas. Vault does not send messages yet: ask each client to open the Vault app, where they see your request and choose to allow it. Until they allow it, a client stays "Invited".</small>
            </label>
            <button className="btn">Add clients</button>
            <p role="status" className="hint">{msg}</p>
            <p role="alert" className="err">{err}</p>
          </form>
        </section>
      </div>
    </Shell>
  )
}
