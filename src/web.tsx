import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { day, fmt, useStore } from './store'
import * as api from './api'
import { Face, PhotoField } from './photo'
import { safeType } from './vault'
import { DarkSwitch, Field, Icon, Otp, Seal, Tile } from './ui'

const when = (utc?: string | null) => (utc ? fmt(day(utc)) : '')
type Me = { phone: string; name: string | null; photo: string | null; isReviewer: boolean; partnerFirm: string | null }
// Who is signed in, shared by the two dashboards so a number that signs in on the wrong page lands on its own.
let current: Me | undefined
/** An owner is signing in or signed in, so no staff member is. */
export const forgetStaff = () => { current = undefined }
const useMe = (page: 'review' | 'partner') => {
  const [me, set] = useState(current)
  const setMe = (m?: Me) => {
    current = m; set(m)
    const right = !m ? page : m.isReviewer && (page === 'review' || !m.partnerFirm) ? 'review' : m.partnerFirm ? 'partner' : page
    if (right !== page) location.hash = '#/' + right
  }
  return [me, setMe] as const
}

// Staff sign in with their mobile number, like everyone else. The server decides who is a reviewer.
// ponytail: the staff session lives in memory only, so a reload signs the reviewer out.
const LOGINS = [
  ['owner', '#/signup', 'My vault', 'Everything your family will need, kept in one safe place.'],
  ['partner', '#/partner', 'Partner', 'Know which of your clients are covered.'],
  ['review', '#/review', 'Reviewer', 'Every claim gets two careful reviews.'],
] as const
type Login = (typeof LOGINS)[number][0]

/** The sign-in page of the web application: one frame, three kinds of login. */
export function SignInFrame({ kind, children }: { kind: Login; children: ReactNode }) {
  return (
    <div className="signin">
      <aside className="pitch"><Seal size={72} /><p className="pitchline">{LOGINS.find(l => l[0] === kind)![3]}</p></aside>
      <div className="staff">
        <nav className="logins" aria-label="Choose your login">{LOGINS.map(([k, href, name]) => <a key={k} href={href} aria-current={k === kind ? 'page' : undefined}>{name}</a>)}</nav>
        {children}
      </div>
    </div>
  )
}

function StaffSignIn({ title, kind, onDone }: { title: string; kind: Login; onDone: (me: Me) => void }) {
  const [phone, setPhone] = useState('')
  const [devCode, setDevCode] = useState<string>()
  const [sent, setSent] = useState(false)
  const [err, setErr] = useState('')
  const [me, setMe] = useState<Me>()
  const { drop } = useStore()
  const ask = async () => setDevCode((await api.requestCode(phone)).devCode)
  const send = async () => {
    setErr('')
    try { await ask(); setSent(true) } catch (e) { setErr((e as Error).message) }
  }
  return (
    <SignInFrame kind={kind}>
      <h1>{title}</h1>
      {!sent && <form className="stack" onSubmit={e => { e.preventDefault(); send() }}>
        <Field label="Your registered mobile number">
          <span className="prefixed"><b>+91</b>
            <input type="tel" inputMode="numeric" required pattern="[6-9][0-9]{9}" maxLength={10} title="A 10-digit Indian mobile number" value={phone} onChange={e => setPhone(e.target.value.replace(/\D/g, ''))} />
          </span>
        </Field>
        <button className="btn">Send code</button>
        <p role="alert" className="err">{err}</p>
      </form>}
      {sent && <Otp to={'+91 ' + phone} onResend={ask} hint={devCode && <>{api.NO_SMS} Your code is <b>{devCode}</b>.</>}
        copy={{ successText: 'Opening your dashboard…', footnote: 'Confirmed with a one-time code' }}
        verify={async code => { await api.verifyCode(phone, code); drop(); setMe(await api.getMe()) }} onDone={() => me && onDone(me)} />}
    </SignInFrame>
  )
}

function Viewer({ label, name, type, load }: { label: string; name: string; type: string; load: () => Promise<Uint8Array> }) {
  const [url, setUrl] = useState('')
  const [err, setErr] = useState('')
  useEffect(() => () => { if (url) URL.revokeObjectURL(url) }, [url])
  const open = async () => {
    setErr('')
    try { setUrl(URL.createObjectURL(new Blob([await load() as BlobPart], { type: safeType(type) }))) } catch (e) { setErr((e as Error).message) }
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
export const initials = (name: string) => name.split(/\s+/).map(w => w[0]).filter(c => /[a-z]/i.test(c ?? '')).slice(0, 2).join('').toUpperCase()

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
    <article className="claim">
      <header className="claimhead">
        <span className="initials">{initials(c.ownerName)}</span>
        <span className="grow"><h2>{c.ownerName}</h2><small>Death reported by {c.claimantName} ({c.relation.toLowerCase()}) on {when(c.raisedAt)}</small></span>
        <span className={'pill ' + STAGE_PILL[c.stage]}>{STAGE_NAME[c.stage]}{c.paused ? ', paused' : ''}</span>
      </header>
      <ol className="track" aria-label="Progress of this claim">
        {STAGES.map((st, i) => <li key={st} className={i < STAGES.indexOf(c.stage) ? 'done' : st === c.stage ? 'now' : ''} aria-current={st === c.stage ? 'step' : undefined}>{STAGE_NAME[st]}</li>)}
      </ol>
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
    </article>
  )
}

export function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="web">
      <header className="webbar">
        <span className="brandmark"><Seal size={36} /><b>Vault</b></span>
        <span><label className="themesw">Dark mode <DarkSwitch /></label></span>
      </header>
      <div className="webmain">{children}</div>
    </div>
  )
}

// The signed-in layout: a side menu on the left, the page on the right.
export type Nav = [key: string, label: string, icon: string, count?: number]
export function Dash({ role, title, me, onOut, nav, tab, onTab, unread, children }: { role: string; title: string; me: Pick<Me, 'phone' | 'name' | 'photo'>; onOut: () => void; nav: Nav[]; tab: string; onTab: (t: string) => void; unread: number; children: ReactNode }) {
  return (
    <div className="web dash">
      <aside className="side">
        <span className="brandmark"><Seal size={34} /><span><b>Vault</b><small>{role}</small></span></span>
        <nav aria-label="Sections">
          {nav.map(([k, label, icon, n]) => <button key={k} aria-current={tab === k ? 'page' : undefined} onClick={() => onTab(k)}><Icon n={icon} size={20} />{label}{!!n && <em>{n}</em>}</button>)}
        </nav>
        <div className="sidefoot">
          <label className="themesw">Dark mode <DarkSwitch /></label>
          <button className="sideout" onClick={onOut}><Icon n="signout" size={20} />Sign out</button>
        </div>
      </aside>
      <div className="dashmain">
        <header className="topbar">
          <span className="grow"><b>{title}</b><small>{today()}</small></span>
          <button className="bell" aria-label={unread ? `Notifications, ${unread} new` : 'Notifications'} aria-current={tab === 'notes' ? 'page' : undefined} onClick={() => onTab('notes')}><Icon n="bell" size={22} />{unread > 0 && <em>{unread}</em>}</button>
          <button className="me" aria-label="Your profile" aria-current={tab === 'profile' ? 'page' : undefined} onClick={() => onTab('profile')}>
            <span className="initials"><Face photo={me.photo} initials={initials(me.name ?? '') || me.phone.slice(-2)} /></span><span><b>{me.name || 'Add your name'}</b><small>{phone(me.phone)}</small></span>
          </button>
        </header>
        {children}
      </div>
    </div>
  )
}

// Notifications are worked out from the lists already on screen; "read" is remembered on this device.
// ponytail: the read list only grows; trim it if it ever matters.
export type Note = { id: string; icon: string; title: string; sub: string; go: () => void }
export function useRead() {
  const [read, set] = useState<string[]>(() => JSON.parse(localStorage.getItem('vault-web-read') ?? '[]'))
  const mark = (ids: string[]) => { const n = [...new Set([...read, ...ids])]; localStorage.setItem('vault-web-read', JSON.stringify(n)); set(n) }
  return [read, mark] as const
}
export function Notes({ notes, read, mark }: { notes: Note[]; read: string[]; mark: (ids: string[]) => void }) {
  const unread = notes.filter(n => !read.includes(n.id))
  return <>
    <div className="pagehead"><div><h1>Notifications</h1><p className="hint">{unread.length ? `${unread.length} new` : 'You have read everything'}</p></div>
      {unread.length > 0 && <button className="btn ghost small" onClick={() => mark(notes.map(n => n.id))}>Mark all as read</button>}</div>
    {notes.length === 0 ? <p className="empty">Nothing to tell you yet.</p> : (
      <ul className="notes panel">
        {notes.map(n => <li key={n.id} className={read.includes(n.id) ? '' : 'new'}>
          <button onClick={() => { mark([n.id]); n.go() }}><span className="kpiicon"><Icon n={n.icon} size={20} /></span><span className="grow"><b>{n.title}</b><small>{n.sub}</small></span>{!read.includes(n.id) && <em>New</em>}<Icon n="next" size={18} /></button>
        </li>)}
      </ul>
    )}
  </>
}

function Profile({ me, role, onSaved, onOut }: { me: Me; role: string; onSaved: (m: Me) => void; onOut: () => void }) {
  const [name, setName] = useState(me.name ?? '')
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  const save = async () => {
    setErr(''); setMsg('')
    try { await api.putName(name.trim()); onSaved({ ...me, name: name.trim() }); setMsg('Saved.') } catch (e) { setErr((e as Error).message) }
  }
  return <>
    <div className="pagehead"><div><h1>Your profile</h1></div></div>
    <div className="grid3">
      <section className="panel">
        <div className="whoami"><span className="grow"><b>{me.name || 'Add your name'}</b><small>{role}</small></span></div>
        <PhotoField photo={me.photo} initials={initials(me.name ?? '') || me.phone.slice(-2)} onSaved={photo => onSaved({ ...me, photo })} />
        <form className="stack" onSubmit={e => { e.preventDefault(); save() }}>
          <label className="field"><span>Your name</span><input value={name} maxLength={60} autoComplete="name" onChange={e => { setName(e.target.value); setMsg('') }} /></label>
          <button className="btn">Save changes</button>
          <p role="status" className="hint">{msg}</p>
          <p role="alert" className="err">{err}</p>
        </form>
      </section>
      <section className="panel">
        <h2>Sign-in details</h2>
        <label className="field"><span>Mobile number</span><input disabled value={phone(me.phone)} /></label>
        <label className="field"><span>Role</span><input disabled value={role} /></label>
        <button className="btn ghost small" onClick={onOut}><Icon n="signout" size={18} />Sign out</button>
      </section>
    </div>
  </>
}

const today = () => new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })

export function Kpi({ label, value, sub, icon, onClick }: { label: string; value: number | string; sub: string; icon: string; onClick: () => void }) {
  return <button className="kpi" onClick={onClick}><span className="kpiicon"><Icon n={icon} size={20} /></span><span>{label}</span><b>{value}</b><small>{sub}</small></button>
}

// One series, one colour: the label on the left and the number on the right carry the meaning.
function Bars({ rows, label }: { rows: [string, number][]; label: string }) {
  const max = Math.max(1, ...rows.map(r => r[1]))
  return <ul className="bars" aria-label={label}>{rows.map(([n, v]) => <li key={n} title={`${n}: ${v}`}><span>{n}</span><i style={{ '--w': v / max } as CSSProperties} /><b>{v}</b></li>)}</ul>
}

const nextStep = (c: api.ReviewClaim) =>
  c.stage === 'raised' ? `Review opens on ${when(c.reviewAt)}`
  : c.stage === 'waiting' ? (c.paused ? 'Release is paused' : `Releases on ${when(c.releaseAt)}`)
  : c.stage === 'released' ? 'Nothing more to do'
  : c.needsMore ? 'Waiting for one more document'
  : !c.certVerified ? 'Verify the certificate'
  : c.approvedByMe ? 'Needs a second reviewer'
  : c.approvals.length === 1 && c.agreedCount < 2 ? 'Waiting for trusted people to agree'
  : `Give the ${c.approvals.length ? 'second' : 'first'} approval`

export function Review() {
  const [me, setMe] = useMe('review')
  const [claims, setClaims] = useState<api.ReviewClaim[]>()
  const [err, setErr] = useState('')
  const [tab, setTab] = useState('overview')
  const [stage, setStage] = useState('') // '' shows every stage
  const [q, setQ] = useState('')
  const [openId, setOpenId] = useState<string>()
  const [read, mark] = useRead()
  const reload = async () => { try { setClaims(await api.getReviewClaims()); setErr('') } catch (e) { setErr((e as Error).message) } }
  useEffect(() => { if (me?.isReviewer) reload() }, [me])
  const out = async () => { await api.signOut(); setMe(undefined); setClaims(undefined); setOpenId(undefined); setTab('overview') }
  if (!me) return <Shell><StaffSignIn title="Reviewer sign-in" kind="review" onDone={setMe} /></Shell>
  const all = claims ?? []
  const count = (st: string) => all.filter(c => c.stage === st).length
  const yours = all.filter(c => c.stage === 'review' && /^(Verify|Give)/.test(nextStep(c))) // only what this reviewer can do now
  const soon = all.filter(c => c.stage === 'waiting').sort((a, b) => (a.releaseAt ?? '').localeCompare(b.releaseAt ?? ''))
  const go = (t: string, st = '') => { setTab(t); setStage(st); setQ(''); setOpenId(undefined) }
  const notes: Note[] = [...all].sort((a, b) => b.raisedAt.localeCompare(a.raisedAt)).map(c => {
    const act = /^(Verify|Give)/.test(nextStep(c))
    const [key, icon, title] =
      c.stage === 'raised' ? ['raised', 'bell', `New death report for ${c.ownerName}`]
      : c.stage === 'waiting' ? (c.paused ? ['paused', 'alert', `Release for ${c.ownerName} is paused`] : ['waiting', 'clock', `${c.ownerName}: approved, the waiting period has started`])
      : c.stage === 'released' ? ['released', 'check', `Items were released for ${c.ownerName}`]
      : c.needsMore ? ['more', 'file', `One more document was requested for ${c.ownerName}`]
      : act ? ['act' + c.approvals.length + c.certVerified, 'alert', `${c.ownerName} needs you`]
      : ['blocked', 'clock', `${c.ownerName}: waiting on other people`]
    return { id: c.id + ':' + key, icon, title, sub: nextStep(c), go: () => setOpenId(c.id) }
  })
  const unread = notes.filter(n => !read.includes(n.id)).length
  const nav: Nav[] = [['overview', 'Overview', 'home'], ['claims', 'Claims', 'file', yours.length]]
  const frame = (body: ReactNode) => <Dash role="Claim review" title="Claim review" unread={unread} me={me} onOut={out} nav={nav} tab={tab} onTab={go}><main>{body}<p role="alert" className="err">{err}</p></main></Dash>
  if (!me.isReviewer) return frame(<><h1>Claim review</h1><p className="banner bad"><Icon n="alert" /><span><b>This number is not a Vault reviewer.</b> Sign out and use your staff number.</span></p></>)
  if (tab === 'profile') return frame(<Profile me={me} role="Vault reviewer" onSaved={setMe} onOut={out} />)
  if (!claims) return frame(<p className="empty">Loading claims…</p>)

  const open = all.find(c => c.id === openId)
  if (open) return frame(<>
    <button className="btn ghost small backbtn" onClick={() => setOpenId(undefined)}><Icon n="back" size={18} />All claims</button>
    <ClaimCard c={open} reload={reload} />
  </>)

  if (tab === 'notes') return frame(<Notes notes={notes} read={read} mark={mark} />)
  const refresh = <button className="btn ghost small" onClick={reload}>Check for new claims</button>
  const who = (c: api.ReviewClaim, sub: string) => <><span className="initials">{initials(c.ownerName)}</span><span className="grow"><b>{c.ownerName}</b><small>{sub}</small></span></>

  if (tab === 'overview') return frame(<>
    <div className="pagehead"><div><h1>Overview</h1><p className="hint">{all.length} claims, {yours.length} waiting for you</p></div>{refresh}</div>
    <div className="kpis">
      <Kpi label="Need your action" value={yours.length} sub="In review, waiting for you" icon="alert" onClick={() => go('claims', 'review')} />
      <Kpi label="Newly reported" value={count('raised')} sub="Owner can still cancel" icon="bell" onClick={() => go('claims', 'raised')} />
      <Kpi label="Waiting period" value={count('waiting')} sub="Approved, not yet released" icon="clock" onClick={() => go('claims', 'waiting')} />
      <Kpi label="Released" value={count('released')} sub="Finished claims" icon="check" onClick={() => go('claims', 'released')} />
    </div>
    <div className="grid3">
      <section className="panel">
        <h2>Claims by stage</h2>
        {all.length ? <Bars label="Number of claims at each stage" rows={STAGES.map(st => [STAGE_NAME[st], count(st)])} /> : <p className="hint">No claims yet.</p>}
        <p className="hint">{all.length} claims in total</p>
      </section>
      <section className="panel">
        <h2>Needs you now</h2>
        {yours.length ? <ul className="todo">{yours.map(c => <li key={c.id}>{who(c, nextStep(c))}<button className="btn small" onClick={() => setOpenId(c.id)}>Open</button></li>)}</ul>
          : <p className="hint">Nothing is waiting for you. Well done.</p>}
      </section>
      <section className="panel">
        <h2>Upcoming releases</h2>
        {soon.length ? <ul className="todo">{soon.map(c => <li key={c.id}>{who(c, nextStep(c))}<button className="btn ghost small" onClick={() => setOpenId(c.id)}>View</button></li>)}</ul>
          : <p className="hint">No release is scheduled.</p>}
      </section>
    </div>
  </>)

  // Claims a reviewer can act on come first; finished ones last.
  const shown = all.filter(c => (!stage || c.stage === stage) && c.ownerName.toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => NEEDS_YOU.indexOf(a.stage) - NEEDS_YOU.indexOf(b.stage))
  return frame(<>
    <div className="pagehead"><div><h1>Claims</h1><p className="hint">{shown.length} of {all.length} claims</p></div>{refresh}</div>
    <div className="toolbar">
      <div className="seg" role="group" aria-label="Show one stage">
        <button aria-pressed={!stage} onClick={() => setStage('')}>All</button>
        {STAGES.map(st => <button key={st} aria-pressed={stage === st} onClick={() => setStage(st)}>{STAGE_NAME[st]} <em>{count(st)}</em></button>)}
      </div>
      <label className="search"><Icon n="search" size={18} /><input type="search" placeholder="Search by name" aria-label="Search claims by name" value={q} onChange={e => setQ(e.target.value)} /></label>
    </div>
    {all.length === 0 ? <p className="empty">No claims are waiting for review.</p>
      : shown.length === 0 ? <p className="empty">No claim matches. Clear the search or choose another stage.</p> : (
      <div className="tablewrap">
        <table>
          <thead><tr><th>Owner</th><th>Reported by</th><th>Reported on</th><th>Stage</th><th>Next step</th><th aria-label="Open" /></tr></thead>
          <tbody>{shown.map(c => <tr key={c.id} className="go" onClick={() => setOpenId(c.id)}>
            <td><span className="initials">{initials(c.ownerName)}</span><b>{c.ownerName}</b></td>
            <td>{c.claimantName}, {c.relation.toLowerCase()}</td>
            <td>{when(c.raisedAt)}</td>
            <td><span className={'pill ' + STAGE_PILL[c.stage]}>{STAGE_NAME[c.stage]}{c.paused ? ', paused' : ''}</span></td>
            <td>{nextStep(c)}</td>
            <td><button className="btn ghost small" aria-label={'Open the claim for ' + c.ownerName} onClick={e => { e.stopPropagation(); setOpenId(c.id) }}>Open</button></td>
          </tr>)}</tbody>
        </table>
      </div>
    )}
  </>)
}

type Client = api.PartnerData['clients'][number]
const label = (c: Client) => c.name || phone(c.phone)
const ago = (at: string) => { const d = Math.floor((Date.now() - Date.parse(at)) / 864e5); return d < 1 ? 'today' : d === 1 ? 'yesterday' : `${d} days ago` }

/** The client wrote this, so it may not be what the form saves. */
const bodyOf = (f: api.PartnerFile): { title: string; type: string; fields: [string, string][] } => {
  try {
    const b = JSON.parse(f.body)
    return { title: String(b.title), type: String(b.type), fields: Array.isArray(b.fields) ? b.fields.filter(Array.isArray).map((x: unknown[]) => [String(x[0]), String(x[1])]) : [] }
  } catch { return { title: 'This file could not be read', type: 'Unreadable', fields: [] } }
}

/** The files a client ticked for this firm. The firm can read them, never change them. */
function ClientFiles({ c }: { c: Client }) {
  return (
    <section className="panel">
      <h2>Files shared with you</h2>
      {c.files.length === 0 ? <p className="hint">{c.status === 'active' ? 'No files yet. The client can choose files for you in Vault, under Partner access.' : 'The client has not allowed your firm yet.'}</p>
        : c.files.map(f => {
          const b = bodyOf(f)
          return (
            <details key={f.id} className="shared">
              <summary><Tile kind={f.kind} sealed={false} /><span className="grow"><b>{b.title}</b><small>{b.type}</small></span></summary>
              <dl className="facts">{b.fields.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
              {f.hasFile && <Viewer label="Open the file" name={f.fileName ?? b.title} type={f.fileType ?? 'application/octet-stream'} load={() => api.getPartnerFile(c.id, f.id)} />}
            </details>
          )
        })}
    </section>
  )
}

function ClientEdit({ c, onBack, onSaved, onRemoved }: { c: Client; onBack: () => void; onSaved: () => Promise<void>; onRemoved: () => Promise<void> }) {
  const [name, setName] = useState(c.name ?? '')
  const [num, setNum] = useState(c.phone)
  const [sure, setSure] = useState(false)
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  const run = async (work: () => Promise<void>) => { setErr(''); setMsg(''); try { await work() } catch (e) { setErr((e as Error).message) } }
  return <>
    <button className="btn ghost small backbtn" onClick={onBack}><Icon n="back" size={18} />All clients</button>
    <div className="pagehead"><div><h1>{label(c)}</h1><p className="hint">{c.status === 'active' ? 'Active' : 'Invited'}, added {when(c.invitedAt)}</p></div></div>
    <div className="grid3">
      <ClientFiles c={c} />
      <section className="panel">
        <h2>Client details</h2>
        <form className="stack" onSubmit={e => { e.preventDefault(); run(async () => { await api.editPartnerClient(c.id, name.trim(), num); await onSaved(); setMsg('Saved.') }) }}>
          <label className="field"><span>Client name</span><input value={name} maxLength={60} onChange={e => { setName(e.target.value); setMsg('') }} /></label>
          <label className="field"><span>Mobile number</span><input value={num} inputMode="numeric" maxLength={10} required onChange={e => { setNum(e.target.value.replace(/\D/g, '')); setMsg('') }} />
            {num !== c.phone && <small>A new number starts again as "Invited".</small>}</label>
          <button className="btn">Save changes</button>
          <p role="status" className="hint">{msg}</p>
          <p role="alert" className="err">{err}</p>
        </form>
      </section>
      <section className="panel">
        <h2>Remove this client</h2>
        <p className="hint">Nothing in the client's vault changes.</p>
        {sure ? <div className="pair"><button className="btn danger small" onClick={() => run(async () => { await api.removePartnerClient(c.id); await onRemoved() })}>Yes, remove</button><button className="btn ghost small" onClick={() => setSure(false)}>Keep client</button></div>
          : <button className="btn ghost small" onClick={() => setSure(true)}><Icon n="trash" size={18} />Remove client</button>}
      </section>
    </div>
  </>
}

export function Partner() {
  const [me, setMe] = useMe('partner')
  const [data, setData] = useState<api.PartnerData>()
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  const [tab, setTab] = useState('overview')
  const [show, setShow] = useState<'all' | 'active' | 'invited' | 'due'>('all')
  const [q, setQ] = useState('')
  const [editId, setEditId] = useState<number>()
  const [copied, setCopied] = useState<number>()
  const [read, mark] = useRead()
  const reload = async () => { try { setData(await api.getPartnerClients()); setErr('') } catch (e) { setErr((e as Error).message) } }
  useEffect(() => { if (me?.partnerFirm) reload() }, [me])
  const out = async () => { await api.signOut(); setMe(undefined); setData(undefined); setMsg(''); setTab('overview') }
  if (!me) return <Shell><StaffSignIn title="Partner sign-in" kind="partner" onDone={setMe} /></Shell>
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
  const invited = clients.filter(c => c.status !== 'active')
  const due = active.filter(c => (c.renewals ?? 0) > 0).sort((a, b) => (b.renewals ?? 0) - (a.renewals ?? 0))
  const renewals = due.reduce((a, c) => a + (c.renewals ?? 0), 0)
  const go = (t: string, s: typeof show = 'all') => { setTab(t); setShow(s); setQ(''); setEditId(undefined); setMsg('') }
  const notes: Note[] = [
    ...due.map(c => ({ id: `${c.phone}:due:${c.renewals}`, icon: 'bell', title: `${label(c)} has ${c.renewals} ${c.renewals === 1 ? 'renewal' : 'renewals'} due`, sub: 'Due in the next 30 days', go: () => go('clients', 'due') })),
    ...(invited.length ? [{ id: 'invited:' + invited.length, icon: 'clock', title: `${invited.length} invited ${invited.length === 1 ? 'client has' : 'clients have'} not allowed your firm yet`, sub: 'Ask them to open the Vault app', go: () => go('clients', 'invited') }] : []),
  ]
  const unread = notes.filter(n => !read.includes(n.id)).length
  const nav: Nav[] = [['overview', 'Overview', 'home'], ['clients', 'Clients', 'family', clients.length], ['invite', 'Invite', 'plus']]
  const frame = (body: ReactNode) => <Dash role="For partners" title={me.partnerFirm ?? 'Vault for partners'} unread={unread} me={me} onOut={out} nav={nav} tab={tab} onTab={t => go(t)}><main>{body}</main></Dash>
  if (!me.partnerFirm) return frame(<><h1>Partner dashboard</h1><p className="banner bad"><Icon n="alert" /><span><b>This number is not a Vault partner.</b> Sign out and use your firm's registered number.</span></p></>)
  if (tab === 'profile') return frame(<Profile me={me} role={me.partnerFirm} onSaved={setMe} onOut={out} />)
  if (tab === 'notes') return frame(<Notes notes={notes} read={read} mark={mark} />)
  const refresh = <button className="btn ghost small" onClick={reload}>Refresh</button>
  const late = [...invited].sort((a, b) => a.invitedAt.localeCompare(b.invitedAt)) // the longest wait first
  const who = (c: Client, sub: string) => <><span className="initials">{initials(c.name ?? '') || c.phone.slice(-2)}</span><span className="grow"><b>{label(c)}</b><small>{sub}</small></span></>
  const remind = async (c: Client) => {
    setErr('')
    try {
      await navigator.clipboard.writeText(`Namaste${c.name ? ' ' + c.name : ''}, ${me.partnerFirm} has invited you on Vault. Please open the Vault app, sign in with this mobile number and tap Allow. We will then see how many of your renewals are due, and can open only the files you choose.`)
      setCopied(c.id)
    } catch { setErr('The reminder could not be copied. Allow copying in your browser and try again.') }
  }

  if (tab === 'invite') return frame(<>
    <div className="pagehead"><div><h1>Invite clients</h1><p className="hint">{me.partnerFirm}</p></div></div>
    <div className="grid3">
      <section aria-label="Invite clients" className="panel">
        <form className="stack" onSubmit={async e => { e.preventDefault(); const t = e.currentTarget.elements.namedItem('phones') as HTMLTextAreaElement; await invite(t.value); t.value = '' }}>
          <label className="field"><span>Mobile numbers</span>
            <textarea name="phones" rows={6} required placeholder={'9820012345\n9833398765'} />
            <small>One per line, or separated by commas.</small>
          </label>
          <button className="btn">Add clients</button>
          <p role="status" className="hint">{msg}</p>
          <p role="alert" className="err">{err}</p>
        </form>
      </section>
    </div>
  </>)

  if (tab === 'overview') return frame(<>
    <div className="pagehead"><div><h1>Overview</h1><p className="hint">{clients.length} {clients.length === 1 ? 'client' : 'clients'} on your list</p></div><span className="pair"><button className="btn small" onClick={() => go('invite')}>Invite clients</button>{data && refresh}</span></div>
    {!data ? <p className="empty">Loading clients…</p> : clients.length === 0 ? <p className="empty">No clients yet. Invite them with their mobile numbers.</p> : <div className="desk2">
      <section className="band" aria-label="Renewals due">
        <p className="bandnum"><b>{renewals}</b> {renewals === 1 ? 'renewal' : 'renewals'} due in the next 30 days</p>
        <p>{due.length === 0 ? 'None of your clients has anything to renew soon.' : due.length === 1 ? 'One client has something to renew.' : `${due.length} clients have something to renew.`}</p>
        {due.length > 0 && <button className="btn small" onClick={() => go('clients', 'due')}>See these clients</button>}
      </section>
      <section className="panel">
        <h2>Who has allowed your firm</h2>
        <div className="split" aria-hidden="true">{active.length > 0 && <i style={{ flexGrow: active.length }} />}{invited.length > 0 && <i className="wait" style={{ flexGrow: invited.length }} />}</div>
        <div className="splitkey">
          <button onClick={() => go('clients', 'active')}><b>{active.length}</b><span><i />Allowed</span></button>
          <button onClick={() => go('clients', 'invited')}><b>{invited.length}</b><span><i className="wait" />No answer yet</span></button>
        </div>
      </section>
      <section className="panel">
        <h2>Clients to call</h2>
        {due.length ? <ul className="todo">{due.slice(0, 5).map(c => <li key={c.id}>{who(c, c.name ? phone(c.phone) : 'No name yet')}<span className="pill info">{c.renewals} due</span><a className="btn ghost small" href={'tel:+91' + c.phone} aria-label={'Call ' + label(c)}>Call</a></li>)}</ul>
          : <p className="hint">Nobody needs a call about a renewal right now.</p>}
        {due.length > 5 && <button className="textlink" onClick={() => go('clients', 'due')}>See all {due.length}</button>}
      </section>
      <section className="panel">
        <h2>Waiting for an answer</h2>
        {late.length ? <>
          <ul className="todo">{late.slice(0, 4).map(c => <li key={c.id}>{who(c, 'Invited ' + ago(c.invitedAt))}<button className="btn ghost small" aria-label={'Copy a reminder for ' + label(c)} onClick={() => remind(c)}>{copied === c.id ? 'Copied' : 'Copy reminder'}</button></li>)}</ul>
          {late.length > 4 && <button className="textlink" onClick={() => go('clients', 'invited')}>See all {late.length}</button>}
        </> : <p className="hint">Everyone you invited has allowed your firm.</p>}
      </section>
    </div>}
    <p className="sr" role="status">{copied ? 'Reminder copied.' : ''}</p>
    <p role="alert" className="err">{err}</p>
  </>)

  const editing = clients.find(c => c.id === editId)
  if (editing) return frame(<ClientEdit key={editing.id} c={editing} onBack={() => setEditId(undefined)} onSaved={reload}
    onRemoved={async () => { const gone = label(editing); await reload(); setEditId(undefined); setQ(''); setMsg(`${gone} removed from your list.`) }} />)

  const rank = (c: Client) => (c.status === 'active' ? 1000 + (c.renewals ?? 0) : 0)
  const find = q.trim().toLowerCase()
  const shown = ({ all: clients, active, invited, due })[show].filter(c => (c.name ?? '').toLowerCase().includes(find) || (/\d/.test(find) && c.phone.includes(find.replace(/\D/g, '')))).sort((a, b) => rank(b) - rank(a))
  const SHOW: [typeof show, string, number][] = [['all', 'All', clients.length], ['active', 'Active', active.length], ['invited', 'Invited', invited.length], ['due', 'Renewals due', due.length]]
  return frame(<>
    <div className="pagehead"><div><h1>Clients</h1><p className="hint">{shown.length} of {clients.length} clients</p></div><span className="pair"><button className="btn small" onClick={() => go('invite')}>Invite clients</button>{data && refresh}</span></div>
    <div className="toolbar">
      <div className="seg" role="group" aria-label="Show a group of clients">
        {SHOW.map(([k, label, n]) => <button key={k} aria-pressed={show === k} onClick={() => setShow(k)}>{label} <em>{n}</em></button>)}
      </div>
      <label className="search"><Icon n="search" size={18} /><input type="search" placeholder="Search by name or number" aria-label="Search clients by name or mobile number" value={q} onChange={e => setQ(e.target.value)} /></label>
    </div>
    <p role="status" className="hint">{msg}</p>
    {!data ? <p className="empty">Loading clients…</p> : clients.length === 0 ? <p className="empty">No clients yet. Invite them with their mobile numbers.</p>
      : shown.length === 0 ? <p className="empty">No client matches. Clear the search or choose another group.</p> : (
      <div className="tablewrap">
        <table className="clients">
          <thead><tr><th>Client</th><th>Mobile</th><th>Status</th><th>Invited</th><th>Renewals and files</th><th aria-label="Open" /></tr></thead>
          <tbody>{shown.map(c => <tr key={c.id} className="go" onClick={() => setEditId(c.id)}><td><span className="initials">{initials(c.name ?? '') || c.phone.slice(-2)}</span>{c.name ? <b>{c.name}</b> : <small>No name yet</small>}</td><td>{phone(c.phone)}</td><td><span className={'pill ' + (c.status === 'active' ? 'confirmed' : 'waiting')}>{c.status === 'active' ? 'Active' : 'Invited'}</span></td><td>{when(c.invitedAt)}</td><td>{c.status !== 'active' ? <small>Not shared yet</small> : c.renewals ? <span className="pill info">{c.renewals} due</span> : <small>None due</small>}{c.files.length > 0 && <> <span className="pill confirmed">{c.files.length} {c.files.length === 1 ? 'file' : 'files'}</span></>}</td><td><button className="btn ghost small" aria-label={'Open ' + label(c)} onClick={e => { e.stopPropagation(); setEditId(c.id) }}>Open</button></td></tr>)}</tbody>
        </table>
      </div>
    )}
    <p role="alert" className="err">{err}</p>
  </>)
}
