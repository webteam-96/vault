import { useEffect, useState, type ReactNode } from 'react'
import { fmt, go, rupee, TODAY, useStore, type State } from './store'
import { Field, Icon, Otp, Screen, Status, Tick } from './ui'
import * as api from './api'
import { LoanTabs } from './bankloans'

/** What is still open, lent or borrowed. Disputed and repaid loans do not count. */
export const owed = (s: State, d: string) => s.loans.filter(l => l.dir === d && l.status !== 'disputed' && !l.repaid).reduce((a, l) => a + l.amount, 0)
const linkUrl = (link: string) => `${location.origin}${location.pathname.replace(/web(\.html)?$/, '')}#/b/confirm/${link}`
const message = (l: State['loans'][number]) =>
  `I have recorded on Vault that ${l.dir === 'lent' ? `I lent you ${rupee(l.amount)}` : `I borrowed ${rupee(l.amount)} from you`} on ${fmt(l.date)}. Please check it and confirm:`

export const LOAN_STATUS = { waiting: 'Waiting', confirmed: 'Confirmed', disputed: 'Disputed', repaid: 'Repaid' }
export const statusOf = (l: State['loans'][number]) => (l.repaid ? 'repaid' : l.status)

export function Loans() {
  const { s, up, refresh } = useStore()
  const ofType = s.loans.filter(l => !s.loanDir || l.dir === s.loanDir)
  const shown = ofType.filter(l => !s.loanStatus || statusOf(l) === s.loanStatus)
  useEffect(() => { refresh().catch(() => {}) }, []) // the other person may have answered since this was last loaded
  return (
    <Screen title="Loan tracker" back="/home" tabs foot={<a className="btn" href="#/loan-new">Record a loan</a>}>
      <LoanTabs />
      <div className="ledger">
        <span><small>You have lent</small><b>{rupee(owed(s, 'lent'))}</b></span>
        <span><small>Loans to pay</small><b>{rupee(owed(s, 'borrowed'))}</b></span>
      </div>
      {s.loans.length === 0 ? <p className="empty">No loans yet. Record one and send the link. The other person confirms it from their own phone.</p> : <>
        <div className="pair filters">
          <select aria-label="Show lent or borrowed" value={s.loanDir ?? ''} onChange={e => up({ loanDir: e.target.value })}>
            <option value="">All loans</option><option value="lent">You lent</option><option value="borrowed">You borrowed</option>
          </select>
          <select aria-label="Show one status" value={s.loanStatus ?? ''} onChange={e => up({ loanStatus: e.target.value })}>
            <option value="">Any status</option>
            {Object.entries(LOAN_STATUS).map(([k, name]) => <option key={k} value={k}>{name} ({ofType.filter(l => statusOf(l) === k).length})</option>)}
          </select>
        </div>
        {shown.length === 0 && <div className="empty"><p>No loans match this filter.</p><button className="textlink" onClick={() => up({ loanDir: '', loanStatus: '' })}>Show all loans</button></div>}
        <div className="tray" hidden={shown.length === 0}>
          {shown.map(l => (
            <a className="row" key={l.id} href={'#/loan/' + l.id}>
              <span className="grow"><b>{l.person}</b><small>{l.dir === 'lent' ? 'You lent' : 'You borrowed'} on {fmt(l.date)}</small></span>
              <span className="end"><b className="amt">{rupee(l.amount)}</b>{l.repaid ? <span className="pill confirmed">Repaid</span> : <Status v={l.status} />}</span>
            </a>
          ))}
        </div>
      </>}
    </Screen>
  )
}

export function LoanNew() {
  const { up, refresh } = useStore()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  return (
    <Screen title="Loan with a friend or family" back="/loans" foot={<><p role="alert" className="err">{err}</p><button className="btn" form="loan" disabled={busy}>{busy ? 'Saving…' : 'Save and get the link'}</button></>}>
      <form id="loan" className="stack" onSubmit={async e => {
        e.preventDefault()
        const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>
        setBusy(true); setErr('')
        try {
          const { id, link } = await api.recordLoan({ dir: f.dir, person: f.person, phone: f.phone, amount: Number(f.amount), date: f.date, note: f.note, yourName: f.yourName })
          try { localStorage.setItem('vault-your-name', f.yourName) } catch { /* private mode: ask again next time */ }
          await refresh()
          up({ lastLoan: id, lastLink: link, loanDir: '', loanStatus: '' }) // so the new loan is in the list
          go('/loan-sent')
        } catch (x) { setErr((x as Error).message); setBusy(false) }
      }}>
        <div className="seg">
          <label><input type="radio" name="dir" value="lent" defaultChecked />I lent</label>
          <label><input type="radio" name="dir" value="borrowed" />I borrowed</label>
        </div>
        <Field label="Person"><input name="person" required maxLength={80} autoComplete="off" /></Field>
        <Field label="Their mobile number"><input name="phone" type="tel" inputMode="numeric" required pattern="[6-9][0-9]{9}" maxLength={10} title="A 10-digit Indian mobile number" /></Field>
        <Field label="Amount (₹)"><input name="amount" type="number" inputMode="numeric" required min={1} max={1000000000} step={1} /></Field>
        <Field label="Date"><input name="date" type="date" required max={TODAY} defaultValue={TODAY} /></Field>
        <Field label="Note"><textarea name="note" rows={2} maxLength={500} /></Field>
        <Field label="Your name"><input name="yourName" required maxLength={80} autoComplete="name" defaultValue={(() => { try { return localStorage.getItem('vault-your-name') ?? '' } catch { return '' } })()} /></Field>
      </form>
    </Screen>
  )
}

export function LoanSent() {
  const { s } = useStore()
  const l = s.loans.find(x => x.id === s.lastLoan)
  const [copied, setCopied] = useState(false)
  if (!l || !s.lastLink) return <Screen title="Loan saved" back="/loans" foot={<a className="btn" href="#/loan-new">Record a loan</a>}><p>The link for a loan is shown once, right after you record it.</p></Screen>
  const url = linkUrl(s.lastLink)
  const text = encodeURIComponent(`${message(l)} ${url}`)
  return (
    <Screen tone="center" back="/loans" foot={<a className="btn ghost" href="#/loans">Back to loans</a>}>
      <span className="waiting-dot" aria-hidden="true"><Icon n="clock" size={36} /></span>
      <h1>Send this link to {l.person}</h1>
      <p>Your loan of <b>{rupee(l.amount)}</b> is waiting for their answer.</p>
      <input className="linkbox" readOnly aria-label="Confirmation link" value={url} onFocus={e => e.target.select()} />
      <div className="send">
        <a className="btn" href={`https://wa.me/91${l.phone}?text=${text}`} target="_blank" rel="noreferrer">Send on WhatsApp</a>
        <div className="pair">
          <a className="btn ghost" href={`sms:+91${l.phone}?body=${text}`}>Send by SMS</a>
          <button className="btn ghost" onClick={() => navigator.clipboard.writeText(url).then(() => setCopied(true), () => setCopied(false))}>{copied ? 'Copied' : 'Copy the link'}</button>
        </div>
      </div>
      <p className="hint">Send it now: this link is shown only once.</p>
    </Screen>
  )
}

export function LoanDetail({ id }: { id: string }) {
  const { s, refresh } = useStore()
  const [err, setErr] = useState('')
  const [asking, setAsking] = useState(false)
  useEffect(() => { refresh().catch(() => {}) }, [])
  const l = s.loans.find(x => x.id === id)
  if (!l) return <Screen title="Loan" back="/loans"><p className="empty">We could not find this loan. It may have been deleted.</p></Screen>
  const act = async (f: () => Promise<void>, then?: string) => {
    setErr('')
    try { await f(); if (then) go(then); await refresh() } catch (x) { setErr((x as Error).message) }
  }
  return (
    <Screen title={l.person} back="/loans" foot={asking ? (
      <div role="alertdialog" aria-labelledby="del-q" className="stack">
        <p id="del-q"><b>Delete this loan forever?</b> The link you sent {l.person} stops working{l.status === 'confirmed' ? ', and their confirmation is lost' : ''}.</p>
        <div className="pair"><button className="btn ghost" onClick={() => setAsking(false)}>Keep it</button><button className="btn danger" onClick={() => act(() => api.deleteLoan(l.id), '/loans')}>Delete</button></div>
      </div>
    ) : (
      <>
        <button className="btn" onClick={() => act(() => api.setLoanRepaid(l.id, !l.repaid))}>{l.repaid ? 'Mark as not repaid' : 'Mark as repaid'}</button>
        <button className="textlink bad" onClick={() => setAsking(true)}>Delete this loan</button>
      </>
    )}>
      {l.repaid && <p className="banner"><Icon n="check" /><span><b>Repaid on {fmt(l.repaid)}.</b> It no longer counts in your totals.</span></p>}
      <div className="amount"><small>{l.dir === 'lent' ? 'You lent' : 'You borrowed'}</small><b>{rupee(l.amount)}</b><Status v={l.status} /></div>
      {l.note && <p>{l.note}</p>}
      {l.status === 'waiting' && <p className="hint">Waiting for {l.person} to answer from the link you sent.</p>}
      {l.dispute && <p className="banner bad"><Icon n="alert" /><span><b>{l.person} says:</b> {l.dispute}</span></p>}
      <h2>History</h2>
      <ol className="history">{l.history.map(([what, when], i) => <li key={i}><b>{what}</b><time>{fmt(when)}</time></li>)}</ol>
      <Field label="Repayment reminder">
        <input type="date" min={TODAY} value={l.reminder ?? ''} onChange={async e => {
          setErr('')
          try { await api.setLoanReminder(l.id, e.target.value || null); await refresh() } catch (x) { setErr((x as Error).message) }
        }} />
      </Field>
      <p role="alert" className="err">{err}</p>
    </Screen>
  )
}

// The other person: a web page opened from a link, no app and no account.
function useLink(param: string) {
  const { s } = useStore()
  const link = param || s.lastLink || ''
  const [loan, setLoan] = useState<api.LinkLoan>()
  const [err, setErr] = useState('')
  useEffect(() => {
    if (!link) return
    let gone = false
    api.getLinkLoan(link).then(x => { if (!gone) setLoan(x) }, e => { if (!gone) setErr((e as api.ApiError).status === 404 ? 'This link does not work. Ask for a new one.' : (e as Error).message) })
    return () => { gone = true }
  }, [link])
  return { link, loan, err }
}

function Linked({ title, back, x, children }: { title: string; back?: string; x: ReturnType<typeof useLink>; children: (l: api.LinkLoan) => ReactNode }) {
  if (!x.link) return <Screen title={title}><p className="empty">Open the link from the message you were sent.</p></Screen>
  if (x.err) return <Screen title={title}><p className="banner bad"><Icon n="alert" /><span>{x.err}</span></p></Screen>
  if (!x.loan) return <Screen title={title}><p className="empty">Opening…</p></Screen>
  return <Screen title={title} back={back}>{children(x.loan)}</Screen>
}

export function BMessage() {
  const { s } = useStore()
  const l = s.loans.find(x => x.id === s.lastLoan)
  if (!l || !s.lastLink) return <Screen title="Messages" tone="sms"><p className="hint">This screen shows the message the other person gets. Record a loan as the owner first.</p></Screen>
  return (
    <Screen title="Messages" tone="sms">
      <p className="sender">A message you send yourself</p>
      <div className="bubble">
        {message(l)}{' '}
        <a href={'#/b/confirm/' + s.lastLink}>{linkUrl(s.lastLink).replace(/^https?:\/\//, '').slice(0, 34)}…</a>
      </div>
    </Screen>
  )
}

export function BConfirm({ link: param }: { link: string }) {
  const x = useLink(param)
  const [sent, setSent] = useState(false)
  const [devCode, setDevCode] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const ask = async () => setDevCode((await api.linkCode(x.link)).devCode)
  const send = async () => {
    setBusy(true); setErr('')
    try { await ask(); setSent(true) } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <Linked title="Confirm the loan" x={x}>{l => l.status !== 'waiting' ? <><p className="empty">This loan has already been answered. You do not need to do anything.</p><Status v={l.status} /></> : <>
      <p><b>{l.ownerName}</b> recorded this on Vault, an app for keeping family papers and loans. Check the details before you confirm.</p>
      <dl className="facts">
        <div><dt>{l.dir === 'lent' ? 'Lent to you by' : 'Borrowed from you by'}</dt><dd>{l.ownerName}</dd></div>
        <div><dt>Amount</dt><dd>{rupee(l.amount)}</dd></div>
        <div><dt>Date</dt><dd>{fmt(l.date)}</dd></div>
        {l.note && <div><dt>Note</dt><dd>{l.note}</dd></div>}
      </dl>
      {sent
        ? <Otp to={'+91 ' + l.phone} onResend={ask} hint={devCode && <>{api.NO_SMS} Your code is <b>{devCode}</b>.</>}
            copy={{ verify: 'Confirm the loan', successTitle: 'Loan confirmed', successText: `${l.ownerName} can now see that you confirmed it.`, footnote: 'Confirmed with a one-time code' }}
            verify={async code => { await api.linkConfirm(x.link, code) }} onDone={() => go('/b/confirmed/' + x.link)} />
        : <><p role="alert" className="err">{err}</p><button className="btn" disabled={busy} onClick={send}>{busy ? 'Sending…' : `Send a code to +91 ${l.phone}`}</button></>}
      <a className="textlink" href={'#/b/dispute/' + x.link}>Something's wrong</a>
    </>}</Linked>
  )
}

export function BDispute({ link: param }: { link: string }) {
  const x = useLink(param)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  return (
    <Linked title="Something's wrong" back={'/b/confirm/' + x.link} x={x}>{l => l.status !== 'waiting' ? <><p className="empty">This loan has already been answered.</p><Status v={l.status} /></> : (
      <form className="stack" onSubmit={async e => {
        e.preventDefault()
        const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>
        setBusy(true); setErr('')
        try { await api.linkDispute(x.link, f.reason, f.note); go('/b/confirmed/' + x.link) } catch (z) { setErr((z as Error).message); setBusy(false) }
      }}>
        <fieldset className="opts"><legend>What is wrong with this loan of {rupee(l.amount)}?</legend>
          {['The amount is wrong.', 'The date is wrong.', l.dir === 'lent' ? 'I never borrowed this.' : 'I never lent this.'].map((r, i) => (
            <label className="opt" key={r}><input type="radio" name="reason" value={r} required defaultChecked={i === 0} /><span><b>{r.slice(0, -1)}</b></span></label>
          ))}
        </fieldset>
        <Field label="Note" hint="Say what the right details are."><textarea name="note" rows={3} maxLength={500} /></Field>
        <p role="alert" className="err">{err}</p>
        <button className="btn" disabled={busy}>{busy ? 'Sending…' : `Send to ${l.ownerName.split(' ')[0]}`}</button>
      </form>
    )}</Linked>
  )
}

export function BConfirmed({ link: param }: { link: string }) {
  const x = useLink(param)
  if (!x.loan) return <Linked title="Loan" x={x}>{() => null}</Linked>
  const l = x.loan, ok = l.status === 'confirmed'
  if (l.status === 'waiting') return <Screen title="Loan"><p className="empty">This loan has not been answered yet.</p><a className="btn" href={'#/b/confirm/' + x.link}>Check the loan</a></Screen>
  return (
    <Screen tone="center">
      {ok ? <Tick /> : <span className="waiting-dot" aria-hidden="true"><Icon n="alert" size={36} /></span>}
      <h1>{ok ? 'Loan confirmed' : 'Dispute sent'}</h1>
      <p>{ok ? `${l.ownerName} can now see that you confirmed ${rupee(l.amount)}.` : `${l.ownerName} can now see what is wrong. The loan shows as disputed for both of you.`}</p>
      <a className="tray promo" href="#/welcome"><span className="grow"><b>Try Vault</b><small>Keep your own papers and loans safe, and decide who in your family sees them.</small></span><Icon n="next" /></a>
    </Screen>
  )
}
