import { useState } from 'react'
import { fmt, go, OWNER, rupee, TODAY, useStore, type Loan, type State } from './store'
import { Field, Icon, Otp, Screen, Status, Tick } from './ui'

const sum = (s: State, d: string) => s.loans.filter(l => l.dir === d && l.status !== 'disputed').reduce((a, l) => a + l.amount, 0)
const patch = (s: State, id: string, p: (l: Loan) => Partial<Loan>) => ({ loans: s.loans.map(l => (l.id === id ? { ...l, ...p(l) } : l)) })

export function Loans() {
  const { s, signedIn } = useStore()
  return (
    <Screen title="Loan tracker" tabs foot={<a className="btn" href="#/loan-new">Record a loan</a>}>
      <div className="ledger">
        <span><small>You have lent</small><b>{rupee(sum(s, 'lent'))}</b></span>
        <span><small>You owe</small><b>{rupee(sum(s, 'borrowed'))}</b></span>
      </div>
      <p className="hint">Disputed loans are not counted in these totals.</p>
      {signedIn && <p className="banner"><Icon n="alert" /><span><b>Loans are not saved yet.</b> Anything you record here is lost when you close the app.</span></p>}
      {s.loans.length === 0 ? <p className="empty">No loans yet. Record one and the other person confirms it from a link.</p> : (
        <div className="tray">
          {s.loans.map(l => (
            <a className="row" key={l.id} href={'#/loan/' + l.id}>
              <span className="grow"><b>{l.person}</b><small>{l.dir === 'lent' ? 'You lent' : 'You borrowed'} on {fmt(l.date)}</small></span>
              <span className="end"><b className="amt">{rupee(l.amount)}</b><Status v={l.status} /></span>
            </a>
          ))}
        </div>
      )}
    </Screen>
  )
}

export function LoanNew() {
  const { up } = useStore()
  return (
    <Screen title="Record a loan" back="/loans" foot={<button className="btn" form="loan">Send for confirmation</button>}>
      <form id="loan" className="stack" onSubmit={e => {
        e.preventDefault()
        const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>
        const id = 'l' + Date.now()
        const loan: Loan = { id, dir: f.dir as Loan['dir'], person: f.person, phone: f.phone, amount: Number(f.amount), date: f.date, note: f.note, status: 'waiting', history: [['Recorded', TODAY]] }
        up(s => ({ loans: [loan, ...s.loans], lastLoan: id }))
        go('/loan-sent')
      }}>
        <div className="seg">
          <label><input type="radio" name="dir" value="lent" defaultChecked />I lent</label>
          <label><input type="radio" name="dir" value="borrowed" />I borrowed</label>
        </div>
        <Field label="Person"><input name="person" required defaultValue="Suresh Nair" autoComplete="off" /></Field>
        <Field label="Their mobile number" hint="We send the confirmation link here."><input name="phone" type="tel" inputMode="numeric" required pattern="[6-9][0-9]{9}" maxLength={10} title="A 10-digit Indian mobile number" defaultValue="9820012345" /></Field>
        <Field label="Amount (₹)"><input name="amount" type="number" inputMode="numeric" required min={1} defaultValue={75000} /></Field>
        <Field label="Date"><input name="date" type="date" required max={TODAY} defaultValue={TODAY} /></Field>
        <Field label="Note"><textarea name="note" rows={2} defaultValue="For college fees" /></Field>
      </form>
    </Screen>
  )
}

export function LoanSent() {
  const { s } = useStore()
  const l = s.loans.find(x => x.id === s.lastLoan) ?? s.loans[0]
  return (
    <Screen tone="center" foot={<a className="btn" href="#/loans">Back to loans</a>}>
      <span className="waiting-dot" aria-hidden="true"><Icon n="clock" size={36} /></span>
      <h1>Sent to {l.person}</h1>
      <p>We sent a message with a link to +91 {l.phone}. This loan of <b>{rupee(l.amount)}</b> shows as waiting until they confirm it.</p>
      <Status v={l.status} />
    </Screen>
  )
}

export function LoanDetail({ id }: { id: string }) {
  const { s, up } = useStore()
  const l = s.loans.find(x => x.id === id)
  if (!l) return <Screen title="Loan" back="/loans"><p className="empty">This loan is not in your tracker.</p></Screen>
  const signed = l.history.some(h => h[0].includes('eSign'))
  return (
    <Screen title={l.person} back="/loans">
      <div className="amount"><small>{l.dir === 'lent' ? 'You lent' : 'You borrowed'}</small><b>{rupee(l.amount)}</b><Status v={l.status} /></div>
      {l.note && <p>{l.note}</p>}
      {l.dispute && <p className="banner bad"><Icon n="alert" /><span><b>{l.person} says:</b> {l.dispute}</span></p>}
      <h2>History</h2>
      <ol className="history">{l.history.map(([what, when], i) => <li key={i}><b>{what}</b><time>{fmt(when)}</time></li>)}</ol>
      <Field label="Repayment reminder" hint={l.reminder ? `Shown under Reminders for ${fmt(l.reminder)}.` : 'Pick a date and it appears under Reminders.'}>
        <input type="date" min={TODAY} value={l.reminder ?? ''} onChange={e => up(st => patch(st, l.id, () => ({ reminder: e.target.value || undefined })))} />
      </Field>
      <button className="btn ghost" disabled={signed} onClick={() => up(st => patch(st, l.id, x => ({ history: [...x.history, ['Sent for Aadhaar eSign', TODAY]] })))}>
        {signed ? 'Sent for Aadhaar eSign' : 'Sign with Aadhaar eSign'}
      </button>
    </Screen>
  )
}

// Borrower: a web page opened from a message link, no app.
const useLoan = () => {
  const { s, up } = useStore()
  const l = s.loans.find(x => x.id === s.lastLoan) ?? s.loans[0]
  return { l, set: (p: (l: Loan) => Partial<Loan>) => up(st => patch(st, l.id, p)) }
}

export function BMessage() {
  const { l } = useLoan()
  return (
    <Screen title="Messages" tone="sms">
      <p className="sender">VM-VAULTS</p>
      <div className="bubble">
        {OWNER} has recorded that {l.dir === 'lent' ? 'he lent you' : 'he borrowed'} {rupee(l.amount)} {l.dir === 'lent' ? '' : 'from you '}on {fmt(l.date)}. Check it and confirm:{' '}
        <a href="#/b/confirm">vault.example/l/7Kq2</a>
      </div>
      <p className="hint">Today, 10:42 am</p>
    </Screen>
  )
}

// Prototype stand-in for the borrower's OTP check until the loan API exists (phase 4).
const protoCheck = () => {
  let left = 3
  return async (code: string) => { if (code === '000000') throw Object.assign(new Error('That code is not right.'), { triesLeft: --left }) }
}

export function BConfirm() {
  const { l, set } = useLoan()
  const [check, setCheck] = useState(protoCheck)
  if (l.status !== 'waiting') return <Screen title="Confirm the loan"><p className="empty">This loan has already been answered. You do not need to do anything.</p><Status v={l.status} /></Screen>
  return (
    <Screen title="Confirm the loan">
      <p><b>{OWNER}</b> recorded this on Vault, an app for keeping family papers and loans. Check the details before you confirm.</p>
      <dl className="facts">
        <div><dt>{l.dir === 'lent' ? 'Lent to you by' : 'Borrowed from you by'}</dt><dd>{OWNER}</dd></div>
        <div><dt>Amount</dt><dd>{rupee(l.amount)}</dd></div>
        <div><dt>Date</dt><dd>{fmt(l.date)}</dd></div>
        {l.note && <div><dt>Note</dt><dd>{l.note}</dd></div>}
      </dl>
      <Otp to={'+91 ' + l.phone.slice(0, 2) + '••••••' + l.phone.slice(-2)} label="Confirm" onResend={() => setCheck(protoCheck)} hint="Prototype: any 6 digits work. 000000 shows the wrong-code message."
        verify={async code => { await check(code); set(x => ({ status: 'confirmed', history: [...x.history, [`Confirmed by ${x.person}`, TODAY]] })); go('/b/confirmed') }} />
      <a className="textlink" href="#/b/dispute">Something's wrong</a>
    </Screen>
  )
}

export function BDispute() {
  const { l, set } = useLoan()
  return (
    <Screen title="Something's wrong" back="/b/confirm" foot={<button className="btn" form="dispute">Send to {OWNER.split(' ')[0]}</button>}>
      <form id="dispute" className="stack" onSubmit={e => {
        e.preventDefault()
        const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>
        set(x => ({ status: 'disputed', dispute: [f.reason, f.note].filter(Boolean).join(' '), history: [...x.history, [`Disputed by ${x.person}`, TODAY]] }))
        go('/b/confirmed')
      }}>
        <fieldset className="opts"><legend>What is wrong with this loan of {rupee(l.amount)}?</legend>
          {['The amount is wrong.', 'The date is wrong.', 'I never borrowed this.'].map((r, i) => (
            <label className="opt" key={r}><input type="radio" name="reason" value={r} required defaultChecked={i === 0} /><span><b>{r.slice(0, -1)}</b></span></label>
          ))}
        </fieldset>
        <Field label="Note" hint="Say what the right details are."><textarea name="note" rows={3} /></Field>
      </form>
    </Screen>
  )
}

export function BConfirmed() {
  const { l } = useLoan()
  const ok = l.status === 'confirmed'
  return (
    <Screen tone="center">
      {ok ? <Tick /> : <span className="waiting-dot" aria-hidden="true"><Icon n="alert" size={36} /></span>}
      <h1>{ok ? 'Loan confirmed' : 'Dispute sent'}</h1>
      <p>{ok ? `${OWNER} can now see that you confirmed ${rupee(l.amount)}.` : `${OWNER} has been told what is wrong. The loan now shows as disputed for both of you.`}</p>
      <a className="tray promo" href="#/welcome"><span className="grow"><b>Try Vault</b><small>Keep your own papers and loans safe, and decide who in your family sees them.</small></span><Icon n="next" /></a>
    </Screen>
  )
}
