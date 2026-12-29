import { useState } from 'react'
import * as api from './api'
import { day, fmt, go, rupee, TODAY, useStore, type State } from './store'
import { ShareWith } from './bankloans'
import { sheet, total, worth, type Line, type Sheet } from './networth'
import { Field, Screen } from './ui'

// Investments: a person's own, and the ones family members chose to show them. The same pages serve both apps.

/** The second value is what "how much" is called for that kind; none means it makes no sense to ask. */
const KINDS: Record<string, string | undefined> = {
  'Gold': 'Weight', 'Silver': 'Weight', 'Mutual fund': 'Units', 'Shares': 'Number of shares', 'Fixed deposit': undefined, 'Bank savings': undefined, 'PPF, EPF or NPS': undefined, 'Life insurance': undefined, 'Property': 'Area', 'Vehicle': undefined, 'Other': 'Quantity',
}
const EXAMPLE: Record<string, string> = { 'Gold': 'Gold bangles', 'Silver': 'Silver coins', 'Mutual fund': 'Nifty index fund', 'Bank savings': 'Savings account', 'Property': 'Flat in Kothrud', 'Vehicle': 'Family car' }
type Inv = api.ApiInvestment
const first = (name: string) => name.split(' ')[0]
const initials = (name: string) => name.split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase()

/** What one family member has shared, in rupees; undefined when they shared nothing. */
export const sharedTotal = (s: State, memberId: string) => { const f = s.familyMoney.find(x => x.memberId === memberId); return f && total(f.items) }
/** Everything this person has, plus what the family shares with them. */
export const familySheet = (s: State) => sheet([...s.money, ...s.familyMoney.flatMap(f => f.items)], [...s.debts, ...s.familyDebts.flatMap(f => f.items)], s.loans)
export const memberSheet = (s: State, memberId: string) => sheet(s.familyMoney.find(f => f.memberId === memberId)?.items ?? [], s.familyDebts.find(f => f.memberId === memberId)?.items ?? [])
/** "−₹5" rather than "₹-5". */
export const signed = (n: number) => (n < 0 ? '−' : '') + rupee(Math.abs(n))

const Gain = ({ l }: { l: Inv[] }) => {
  const put = l.reduce((a, i) => a + i.invested, 0), d = total(l) - put
  return d === 0 ? null : <span className={'gain ' + (d > 0 ? 'up' : 'down')}>{d > 0 ? '+' : '−'}{rupee(Math.abs(d))}</span>
}

const FIRST = 4
function Holder({ name, sub, items, empty, mine, t }: { t: Sheet; name: string; sub: string; items: Inv[]; empty: string; mine?: boolean }) {
  const { s } = useStore()
  const [all, setAll] = useState(false)
  const seen = (i: Inv) => { const n = s.family.filter(f => i.shared.includes(f.memberId)).map(f => first(f.ownerName)); return n.length ? 'shared with ' + n.join(', ') : 'only you' }
  return (
    <section className="panel access" aria-label={name}>
      <header>
        <span className="initials" aria-hidden="true">{initials(name)}</span>
        <span className="grow"><b>{name}</b><small>{sub}</small></span>
        {items.length > 0 && <span className="end"><b>{rupee(total(items))}</b><Gain l={items} /></span>}
      </header>
      {items.length === 0 ? <p className="hint">{empty}</p> : <>
        <ul className="todo">{items.slice(0, all ? undefined : FIRST).map(i => <li key={i.id}><a href={'#/money-item/' + i.id}><span className="grow"><b>{i.name}</b><small>{i.kind}{mine ? ', ' + seen(i) : ''}</small></span><b>{rupee(worth(i))}</b></a></li>)}</ul>
        {items.length > FIRST && <button className="textlink" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Show less' : `Show ${items.length - FIRST} more`}</button>}
      </>}
      {t.debts > 0 && <p className="nets"><span>Owes <b>{rupee(t.debts)}</b></span><span>Net worth <b>{signed(t.net)}</b></span></p>}
    </section>
  )
}

function Lines({ title, lines, sum, off }: { off: string; title: string; lines: Line[]; sum: number }) {
  const [all, setAll] = useState(false)
  return <section className={off}><h3><span>{title}</span><b>{rupee(sum)}</b></h3>
    {lines.length === 0 ? <p className="hint">Nothing added yet.</p> : <dl className="kinds">{lines.slice(0, all ? undefined : FIRST).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{rupee(v)}</dd><i aria-hidden="true"><i style={{ width: `${(v / lines[0][1]) * 100}%` }} /></i></div>)}</dl>}
    {lines.length > FIRST && <button className="textlink" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Show less' : `Show ${lines.length - FIRST} more`}</button>}
  </section>
}
// The app shows one part at a time. The web application has room for all of them, so its styles ignore the tabs.
const PARTS = [['own', 'You own'], ['owe', 'You owe'], ['people', 'By person']] as const
type Part = typeof PARTS[number][0]
let lastPart: Part = 'own' // coming back from an investment opens the same tab
function NetWorth({ t, title, part, setPart }: { t: Sheet; title: string; part: Part; setPart: (p: Part) => void }) {
  const off = (p: Part) => part === p ? '' : 'off'
  return (
    <div className="networth">
      <div className="wealthsum">
        <small>{title}</small>
        <b>{signed(t.net)}</b>
        <p className="sumline"><span>You own<b>{rupee(t.assets)}</b></span><i aria-label="minus">−</i><span>You owe<b>{rupee(t.debts)}</b></span></p>
      </div>
      <div className="tabs2 parts" role="group" aria-label="Show">{PARTS.map(([k, label]) => <button key={k} aria-pressed={part === k} onClick={() => setPart(k)}>{label}</button>)}</div>
      <Lines off={off('own')} title="What you own" lines={t.own} sum={t.assets} />
      <Lines off={off('owe')} title="What you owe" lines={t.owe} sum={t.debts} />
      <details className={off('own')}><summary>What is net worth?</summary>
        <p>It is the money you would have if you sold everything you own today and paid back every loan. We add up the value today of your gold, funds, deposits, property and money you lent. Then we take away what is still to pay on your loans and cards. The full balance counts, not the monthly EMI.</p>
        <p>If two people own something together, such as a home, add it once.</p>
      </details>
      <div className={'pair ' + off('owe')}><a className="btn ghost" href="#/bank-loan-new">Add a bank loan</a><a className="btn ghost" href="#/bank-loans">See bank loans</a></div>
    </div>
  )
}

export function Money() {
  const { s } = useStore()
  const [part, setPart] = useState(lastPart)
  const all = familySheet(s), some = all.assets > 0 || all.debts > 0
  const off = some && part !== 'people' ? ' off' : ''
  const shares = (id: string) => s.familyMoney.some(f => f.memberId === id) || s.familyDebts.some(f => f.memberId === id)
  const sharing = s.members.filter(m => shares(m.id)), quiet = s.members.filter(m => !shares(m.id))
  return (
    <Screen title="Investments" back="/home" tabs foot={<a className="btn" href="#/money-new">Add an investment</a>}>
      {some && <NetWorth part={part} setPart={p => { lastPart = p; setPart(p) }} t={all} title={sharing.length ? 'Family net worth' : 'Your net worth'} />}
      <h2 className={'personhead' + off}>{sharing.length ? 'By person' : 'Your investments'}</h2>
      <div className={'people' + off}>
        <Holder mine name={s.name || 'You'} sub="Your investments" items={s.money} t={sheet(s.money, s.debts, s.loans)} empty="Nothing added yet. Add gold, mutual funds, shares, deposits, property and more." />
        {sharing.map(m => <Holder key={m.id} name={m.name} sub={m.relation} items={s.familyMoney.find(f => f.memberId === m.id)?.items ?? []} t={memberSheet(s, m.id)} empty="No investments shared." />)}
      </div>
      {quiet.length > 0 && <p className={'hint' + off}>{quiet.map(m => first(m.name)).join(', ')} {quiet.length === 1 ? 'has' : 'have'} not shared anything with you yet. They can do it from Investments and Bank loans in their own Vault account.</p>}
    </Screen>
  )
}

export function MoneyItem({ id }: { id: string }) {
  const { s, refresh } = useStore()
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const own = s.money.find(x => x.id === id)
  const from = s.familyMoney.find(f => f.items.some(x => x.id === id))
  const i = own ?? from?.items.find(x => x.id === id)
  if (!i) return <Screen title="Investment" back="/money"><p className="empty">We could not find this investment. It may have been deleted, or it is no longer shared with you.</p></Screen>
  const by = s.members.find(m => m.id === from?.memberId)?.name
  const seen = s.family.filter(f => i.shared.includes(f.memberId)).map(f => f.ownerName)
  const facts: [string, string | null][] = [
    ['Type', i.kind], [i.kind === 'Bank savings' ? 'Balance' : 'Invested', rupee(i.invested)], ['Value today', i.kind === 'Bank savings' ? null : i.value === null ? 'Not given' : rupee(i.value)], [KINDS[i.kind] ?? 'Quantity', i.quantity],
    ['Date', i.date && fmt(i.date)], ['Note', i.note], ['Last updated', fmt(day(i.updatedAt))],
  ]
  return (
    <Screen title={i.name} back="/money" foot={own && (asking ? (
      <div role="alertdialog" aria-labelledby="del-q" className="stack">
        <p id="del-q"><b>Delete {i.name}?</b> {seen.length ? `${seen.join(' and ')} will no longer see it.` : 'It cannot be brought back.'}</p>
        <p role="alert" className="err">{err}</p>
        <div className="pair"><button className="btn ghost" autoFocus disabled={busy} onClick={() => setAsking(false)}>Keep it</button><button className="btn danger" disabled={busy} onClick={async () => {
          setBusy(true); setErr('')
          try { await api.deleteInvestment(i.id); go('/money'); await refresh() } catch (e) { setErr((e as Error).message); setBusy(false) }
        }}>{busy ? 'Deleting…' : 'Delete'}</button></div>
      </div>
    ) : (
      <><a className="btn" href={'#/money-edit/' + i.id}>Edit</a><button className="textlink bad" onClick={() => setAsking(true)}>Delete this investment</button></>
    ))}>
      <div className="amount"><small>{i.kind === 'Bank savings' ? 'Balance' : i.value === null ? 'Invested' : 'Value today'}</small><b>{rupee(worth(i))}</b><Gain l={[i]} /></div>
      <dl className="facts">{facts.filter(f => f[1]).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      {own ? <><h2>Who sees it</h2><p>{seen.length ? `You and ${seen.join(', ')}` : 'Only you'}</p></> : <p className="hint">Shared with you by {by}. Only {first(by ?? 'they')} can change it.</p>}
    </Screen>
  )
}

export function MoneyForm({ id }: { id?: string }) {
  const { s, refresh } = useStore()
  const was = s.money.find(x => x.id === id)
  const [kind, setKind] = useState(was?.kind ?? '')
  const [invested, setInvested] = useState(String(was?.invested ?? ''))
  const [value, setValue] = useState(String(was?.value ?? ''))
  const [shared, setShared] = useState(was?.shared ?? [])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const back = id ? '/money-item/' + id : '/money'
  if (id && !was) return <Screen title="Edit investment" back="/money"><p className="empty">We could not find this investment.</p></Screen>
  const digits = (x: string) => x.replace(/\D/g, '')
  return (
    <Screen title={id ? 'Edit investment' : 'Add an investment'} back={back} foot={<><p role="alert" className="err">{err}</p><button className="btn" form="money" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button></>}>
      <form id="money" className="stack" onSubmit={async e => {
        e.preventDefault()
        const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>
        setBusy(true); setErr('')
        try {
          await api.saveInvestment({ kind, name: f.name.trim(), invested: Number(invested), value: value && kind !== 'Bank savings' ? Number(value) : null, date: f.date || null, quantity: f.quantity?.trim() || null, note: f.note.trim() || null, shared }, id)
          await refresh()
          go(back)
        } catch (x) { setErr((x as Error).message); setBusy(false) }
      }}>
        <Field label="Type"><select required value={kind} onChange={e => setKind(e.target.value)}><option value="" disabled>Choose one</option>{Object.keys(KINDS).map(k => <option key={k}>{k}</option>)}</select></Field>
        <Field label="Name"><input name="name" required maxLength={80} autoComplete="off" defaultValue={was?.name} placeholder={EXAMPLE[kind]} /></Field>
        <Field label={kind === 'Bank savings' ? 'Balance today (₹)' : kind === 'Life insurance' ? 'Premiums paid so far (₹)' : kind === 'Property' || kind === 'Vehicle' ? 'Price you paid (₹)' : 'Amount invested (₹)'}><input required inputMode="numeric" autoComplete="off" maxLength={10} value={invested} onChange={e => setInvested(digits(e.target.value))} /></Field>
        {kind !== 'Bank savings' && <Field label="Value today (₹)" hint={kind === 'Life insurance' ? 'What you would get if you closed the policy today.' : 'Leave it empty if you do not know.'}><input inputMode="numeric" autoComplete="off" maxLength={10} value={value} onChange={e => setValue(digits(e.target.value))} /></Field>}
        {KINDS[kind] && <Field key={kind} label={KINDS[kind]}><input name="quantity" maxLength={40} autoComplete="off" defaultValue={was?.kind === kind ? was.quantity ?? '' : ''} placeholder={kind === 'Gold' || kind === 'Silver' ? '20 grams' : ''} /></Field>}
        <Field label="Date of investment"><input name="date" type="date" max={TODAY} defaultValue={was?.date ?? ''} /></Field>
        <Field label="Note"><textarea name="note" rows={3} maxLength={500} defaultValue={was?.note ?? ''} /></Field>
        <ShareWith shared={shared} setShared={setShared} />
      </form>
    </Screen>
  )
}
