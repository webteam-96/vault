import { useRef, useState } from 'react'
import { addDays, fmt, OWNER, TODAY, useStore } from './store'
import { Icon } from './ui'

const REVIEWERS = ['Anita Desai', 'Farhan Qureshi']

export function Review() {
  const { s, up } = useStore()
  const c = s.claim
  const [me, setMe] = useState(REVIEWERS[0])
  const dlg = useRef<HTMLDialogElement>(null)
  const set = (p: Partial<typeof c>) => up({ claim: { ...c, ...p } })
  const nth = c.approvals.length === 0 ? 'first' : 'second'
  const blocked =
    c.cert !== 'verified' ? 'Verify the certificate first.'
    : c.approvals.includes(me) ? 'The second approval must come from a different reviewer.'
    : c.approvals.length === 1 && c.agreed < 2 ? 'Blocked until 2 trusted people agree.'
    : ''
  const approve = () => {
    const approvals = [...c.approvals, me]
    set(approvals.length === 2 ? { approvals, stage: 'waiting', releaseOn: addDays(TODAY, s.release.days) } : { approvals })
  }
  const checks: [string, boolean, string][] = [
    ['Certificate verified', c.cert === 'verified', c.cert === 'more' ? 'One more document requested from the family' : c.cert === 'verified' ? 'Matched with the civil registration record' : 'Not checked yet'],
    ['Claimant named by the owner', true, 'Sunita Joshi, wife'],
    ['Owner alerted, no response', true, `Push and SMS sent on ${fmt(TODAY)}`],
    ['Trusted people agreed', c.agreed >= 2, `${c.agreed} of 2 have agreed`],
  ]
  return (
    <div className="web">
      <header className="webbar">
        <b>Vault review</b>
        <label>Signed in as <select value={me} onChange={e => setMe(e.target.value)}>{REVIEWERS.map(r => <option key={r}>{r}</option>)}</select></label>
      </header>
      <main>
        <h1>Claim review</h1>
        {c.stage === 'review' ? (
          <div className="review">
            <section aria-label="Death certificate">
              <div className="cert">
                <b>Certificate of death</b>
                <dl><div><dt>Name</dt><dd>{OWNER}</dd></div><div><dt>Registration no.</dt><dd>D-2026-118204</dd></div><div><dt>Issued by</dt><dd>Pune Municipal Corporation</dd></div></dl>
                <i /><i /><i />
              </div>
              <div className="pair">
                <button className="btn" disabled={c.cert === 'verified'} onClick={() => set({ cert: 'verified' })}>{c.cert === 'verified' ? 'Certificate verified' : 'Mark as verified'}</button>
                <button className="btn ghost" disabled={c.cert !== 'pending'} onClick={() => set({ cert: 'more' })}>Ask for one more document</button>
              </div>
            </section>
            <section aria-label="Checks and approval">
              <p className="privacy"><Icon n="lock" size={18} />You see the claim, never what is inside the vault.</p>
              <ul className="checks">
                {checks.map(([t, ok, sub]) => <li key={t} className={ok ? 'ok' : ''}><Icon n={ok ? 'check' : 'clock'} size={18} /><span><b>{t}</b><small>{sub}</small></span></li>)}
              </ul>
              <p>Approvals: {c.approvals.length} of 2{c.approvals.length ? ` (${c.approvals.join(', ')})` : ''}</p>
              <button className="btn" disabled={!!blocked} onClick={() => dlg.current?.showModal()}>Give the {nth} approval</button>
              <p className="hint" aria-live="polite">{blocked}</p>
            </section>
            <dialog ref={dlg}>
              <form method="dialog">
                <h2>Give the {nth} approval?</h2>
                <p>You confirm, as {me}, that this claim for {OWNER} passes every check. {nth === 'second' ? `Release will be scheduled for ${fmt(addDays(TODAY, s.release.days))}.` : 'A second reviewer must also approve.'}</p>
                <div className="pair"><button className="btn ghost" value="no">Not yet</button><button className="btn" value="yes" onClick={approve}>Approve</button></div>
              </form>
            </dialog>
          </div>
        ) : c.stage === 'waiting' || c.stage === 'released' ? (
          <p className="banner"><Icon n="check" /><span><b>Approved by {c.approvals.join(' and ')}.</b> {c.stage === 'released' ? 'Items have been released.' : `Release is scheduled for ${fmt(c.releaseOn)}, the end of the ${s.release.days}-day waiting period.`}{c.paused ? ' Release is paused.' : ''}</span></p>
        ) : (
          <p className="empty">No claims are waiting for review.{c.stage === 'raised' ? ' One claim is with the owner, who has been alerted and can still cancel it.' : ''}</p>
        )}
      </main>
    </div>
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
