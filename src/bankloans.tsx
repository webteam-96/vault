import { useState } from 'react'
import * as api from './api'
import { day, fmt, go, inDays, rupee, TODAY, useStore } from './store'
import { left, nextEmi } from './networth'
import { Field, Icon, Screen } from './ui'

// Loans from a bank, a finance company or a card. Loans between people are in loans.tsx: the other person confirms those.

const KINDS: Record<string, [about: string, icon: string]> = {
  'Home loan': ['To buy or build a home', 'home'], 'Car loan': ['To buy a car', 'car'], 'Two-wheeler loan': ['To buy a bike or scooter', 'car'], 'Gold loan': ['Money borrowed against gold', 'lock'],
  'Education loan': ['For college or study abroad', 'note'], 'Personal loan': ['For a wedding, travel, treatment or other need', 'user'], 'Business loan': ['For a shop or business', 'briefcase'],
  'Loan against property': ['Money borrowed against a home or shop', 'home'], 'Credit card dues': ['The amount you have not paid yet', 'file'], 'Other loan': ['Any other loan with a company', 'loans'],
}
type Debt = api.ApiBankLoan

/** The two kinds of loan, on top of both lists. */
export const LoanTabs = ({ bank }: { bank?: boolean }) => (
  <nav className="tabs2" aria-label="Kind of loan">
    <a href="#/loans" aria-current={bank ? undefined : 'page'}>Friends and family</a>
    <a href="#/bank-loans" aria-current={bank ? 'page' : undefined}>Bank loans</a>
  </nav>
)

export function DebtCard({ l }: { l: Debt }) {
  const paid = Math.max(0, Math.min(100, Math.round((1 - l.left / l.amount) * 100))), next = nextEmi(l, TODAY)
  return (
    <a className="panel debt" href={'#/bank-loan/' + l.id}>
      <header><span className="initials"><Icon n={KINDS[l.kind]?.[1] ?? 'loans'} size={20} /></span><span className="grow"><b>{l.kind}</b><small>{l.lender}</small></span>{l.left === 0 && <span className="pill confirmed">Paid off</span>}</header>
      {l.left > 0 && <p><b>{rupee(l.left)}</b> <small>left of {rupee(l.amount)}</small></p>}
      <i className="meter" role="img" aria-label={`${paid}% paid`}><i style={{ width: paid + '%' }} /></i>
      <small className="between"><span>{paid}% paid</span>{next && l.emi && <span>EMI {rupee(l.emi)}, {inDays(next).toLowerCase()}</span>}</small>
    </a>
  )
}

export function BankLoans() {
  const { s } = useStore()
  const open = s.debts.filter(l => l.left > 0), emi = open.reduce((a, l) => a + (l.emi ?? 0), 0)
  return (
    <Screen title="Loan tracker" back="/home" tabs foot={<a className="btn" href="#/bank-loan-new">Add a bank loan</a>}>
      <LoanTabs bank />
      {s.debts.length === 0 ? <p className="empty">No bank loans yet. Add a home, car, gold or education loan, or what you owe on a credit card. We remind you before each EMI.</p> : <>
        <div className="ledger">
          <span><small>Still to pay</small><b>{rupee(left(s.debts))}</b></span>
          <span><small>EMI each month</small><b>{rupee(emi)}</b></span>
        </div>
        <div className="people">{s.debts.map(l => <DebtCard key={l.id} l={l} />)}</div>
      </>}
      {s.familyDebts.map(f => {
        const m = s.members.find(x => x.id === f.memberId)
        return m && <section key={f.memberId} className="stack"><h2>Shared by {m.name}</h2><div className="people">{f.items.map(l => <DebtCard key={l.id} l={l} />)}</div></section>
      })}
    </Screen>
  )
}

const body = ({ id, updatedAt, ...l }: Debt): api.NewBankLoan => l

export function BankLoan({ id }: { id: string }) {
  const { s, refresh } = useStore()
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const own = s.debts.find(x => x.id === id), from = s.familyDebts.find(f => f.items.some(x => x.id === id))
  const l = own ?? from?.items.find(x => x.id === id)
  if (!l) return <Screen title="Bank loan" back="/bank-loans"><p className="empty">We could not find this loan. It may have been deleted, or it is no longer shared with you.</p></Screen>
  const by = s.members.find(m => m.id === from?.memberId)?.name, seen = s.family.filter(f => l.shared.includes(f.memberId)).map(f => f.ownerName), next = nextEmi(l, TODAY)
  const act = async (f: () => Promise<unknown>, then?: string) => {
    setBusy(true); setErr('')
    try { await f(); if (then) go(then); await refresh() } catch (e) { setErr((e as Error).message) }
    setBusy(false)
  }
  const facts: [string, string | null | undefined | false][] = [
    ['Bank or company', l.lender], ['Loan amount', rupee(l.amount)], ['Already paid', l.amount > l.left && rupee(l.amount - l.left)], ['Monthly EMI', l.emi !== null && rupee(l.emi)], ['Next EMI', next && fmt(next)],
    ['Interest rate', l.rate !== null && l.rate + '% a year'], ['Start date', l.start && fmt(l.start)], ['Last EMI', l.end && fmt(l.end)], ['Account', l.last4 && 'Ends in ' + l.last4], ['Note', l.note], ['Last updated', fmt(day(l.updatedAt))],
  ]
  return (
    <Screen title={l.kind} back="/bank-loans" foot={own && (asking ? (
      <div role="alertdialog" aria-labelledby="del-q" className="stack">
        <p id="del-q"><b>Delete this loan?</b> It cannot be brought back.</p>
        <div className="pair"><button className="btn ghost" autoFocus disabled={busy} onClick={() => setAsking(false)}>Keep it</button><button className="btn danger" disabled={busy} onClick={() => act(() => api.deleteBankLoan(l.id), '/bank-loans')}>Delete</button></div>
      </div>
    ) : <><a className="btn" href={'#/bank-loan-edit/' + l.id}>Edit</a><button className="textlink bad" onClick={() => setAsking(true)}>Delete this loan</button></>)}>
      <DebtCard l={l} />
      {own && l.left > 0 && l.emi && (
        <button className="btn ghost" disabled={busy} onClick={() => act(() => api.saveBankLoan({ ...body(l), left: Math.max(0, l.left - l.emi!) }, l.id))}>I paid this month's EMI</button>
      )}
      {own && l.left > 0 && l.emi && <p className="hint">This takes {rupee(Math.min(l.emi, l.left))} off what is left. Part of an EMI is interest, so check the balance with your bank now and then, and correct it with Edit.</p>}
      <p role="alert" className="err">{err}</p>
      <dl className="facts">{facts.filter(f => f[1]).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      {own ? <><h2>Who sees it</h2><p>{seen.length ? `You and ${seen.join(', ')}` : 'Only you'}</p></> : <p className="hint">Shared with you by {by}. Only they can change it.</p>}
    </Screen>
  )
}

export function BankLoanForm({ id }: { id?: string }) {
  const { s, refresh } = useStore()
  const was = s.debts.find(x => x.id === id)
  const [kind, setKind] = useState(was?.kind ?? '')
  const [n, setN] = useState({ amount: String(was?.amount ?? ''), left: String(was?.left ?? ''), emi: String(was?.emi ?? ''), last4: was?.last4 ?? '' })
  const [shared, setShared] = useState(was?.shared ?? [])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const back = id ? '/bank-loan/' + id : '/bank-loans', card = kind === 'Credit card dues'
  if (id && !was) return <Screen title="Edit loan" back="/bank-loans"><p className="empty">We could not find this loan.</p></Screen>
  const num = (k: keyof typeof n, max = 10) => ({ inputMode: 'numeric' as const, autoComplete: 'off', maxLength: max, value: n[k], onChange: (e: React.ChangeEvent<HTMLInputElement>) => setN({ ...n, [k]: e.target.value.replace(/\D/g, '') }) })
  return (
    <Screen title={id ? 'Edit loan' : 'Add a bank loan'} back={back} foot={<><p role="alert" className="err">{err}</p><button className="btn" form="debt" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button></>}>
      <form id="debt" className="stack" onSubmit={async e => {
        e.preventDefault()
        const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>
        const due = Number(n.left || n.amount)
        setBusy(true); setErr('')
        try {
          await api.saveBankLoan({
            kind, lender: f.lender.trim(), amount: card ? Math.max(1, due, was?.amount ?? 0) : Number(n.amount), left: due, emi: !card && n.emi ? Number(n.emi) : null, emiDay: f.emiDay ? Number(f.emiDay) : null,
            rate: f.rate ? Number(f.rate) : null, start: f.start || null, end: f.end || null, last4: n.last4 || null, note: f.note.trim() || null, shared,
          }, id)
          await refresh()
          go(back)
        } catch (x) { setErr((x as Error).message); setBusy(false) }
      }}>
        <Field label="Type of loan" hint={KINDS[kind]?.[0]}><select required value={kind} onChange={e => setKind(e.target.value)}><option value="" disabled>Choose one</option>{Object.keys(KINDS).map(k => <option key={k}>{k}</option>)}</select></Field>
        <Field label="Bank or company"><input name="lender" required maxLength={80} autoComplete="off" defaultValue={was?.lender} /></Field>
        {!card && <Field label="Loan amount (₹)"><input required {...num('amount')} /></Field>}
        <Field label="Still to pay (₹)" hint={card ? 'What you owe today, not your card limit.' : 'Your bank app shows this as the outstanding balance. Leave it empty for a new loan.'}><input required={card} {...num('left')} /></Field>
        {!card && <Field label="Monthly EMI (₹)"><input {...num('emi')} /></Field>}
        <Field label={card ? 'Bill due on day' : 'EMI is paid on day'} hint="1 to 31. We remind you before it."><input name="emiDay" type="number" inputMode="numeric" min={1} max={31} defaultValue={was?.emiDay ?? ''} /></Field>
        {!card && <>
          <Field label="Interest rate (% a year)"><input name="rate" type="number" inputMode="decimal" min={0} max={100} step={0.01} defaultValue={was?.rate ?? ''} /></Field>
          <Field label="Start date"><input name="start" type="date" defaultValue={was?.start ?? ''} /></Field>
          <Field label="Date of the last EMI"><input name="end" type="date" defaultValue={was?.end ?? ''} /></Field>
        </>}
        <Field label={card ? 'Last 4 digits of the card' : 'Last 4 digits of the loan account'}><input pattern="[0-9]{4}" title="4 digits" {...num('last4', 4)} /></Field>
        <Field label="Note"><textarea name="note" rows={3} maxLength={500} defaultValue={was?.note ?? ''} /></Field>
        <ShareWith shared={shared} setShared={setShared} />
      </form>
    </Screen>
  )
}

/** Who in the family may see an investment or a bank loan. */
export function ShareWith({ shared, setShared }: { shared: string[]; setShared: (f: (l: string[]) => string[]) => void }) {
  const { s } = useStore()
  return (
    <fieldset><legend>Who can see it</legend>
      {s.family.length === 0 ? <p className="banner"><Icon n="lock" /><span>Only you. To share it, ask your family member to add your mobile number in their Family page.</span></p> : (
        <div className="tray">{s.family.map(f => <label className="row" key={f.memberId}><span className="grow"><b>{f.ownerName}</b><small>You are their {f.relation.toLowerCase()}</small></span>
          <input type="checkbox" checked={shared.includes(f.memberId)} onChange={() => setShared(l => l.includes(f.memberId) ? l.filter(x => x !== f.memberId) : [...l, f.memberId])} /></label>)}</div>
      )}
    </fieldset>
  )
}
