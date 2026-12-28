import { useState } from 'react'
import * as api from './api'
import { day, fmt, go, rupee, TODAY, useStore, type State } from './store'
import { Field, Icon, Screen } from './ui'

// Investments: a person's own, and the ones family members chose to show them. The same pages serve both apps.

/** The second value is what "how much" is called for that kind; none means it makes no sense to ask. */
const KINDS: Record<string, string | undefined> = {
  'Gold or silver': 'Weight', 'Mutual fund': 'Units', 'Shares': 'Number of shares', 'Fixed deposit': undefined, 'PPF, EPF or NPS': undefined, 'Property': 'Area', 'Other': 'Quantity',
}
type Inv = api.ApiInvestment
const worth = (i: Inv) => i.value ?? i.invested
const total = (l: Inv[]) => l.reduce((a, i) => a + worth(i), 0)
const first = (name: string) => name.split(' ')[0]
const initials = (name: string) => name.split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase()

/** What one family member has shared, in rupees; undefined when they shared nothing. */
export const sharedTotal = (s: State, memberId: string) => { const f = s.familyMoney.find(x => x.memberId === memberId); return f && total(f.items) }
export const allTotal = (s: State) => total([...s.money, ...s.familyMoney.flatMap(f => f.items)])

const Gain = ({ l }: { l: Inv[] }) => {
  const put = l.reduce((a, i) => a + i.invested, 0), d = total(l) - put
  return d === 0 ? null : <span className={'gain ' + (d > 0 ? 'up' : 'down')}>{d > 0 ? '+' : '−'}{rupee(Math.abs(d))}</span>
}

const FIRST = 4
function Holder({ name, sub, items, empty, mine }: { name: string; sub: string; items: Inv[]; empty: string; mine?: boolean }) {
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
    </section>
  )
}

export function Money() {
  const { s } = useStore()
  const everything = [...s.money, ...s.familyMoney.flatMap(f => f.items)]
  const sum = total(everything), put = everything.reduce((a, i) => a + i.invested, 0)
  const kinds = Object.keys(KINDS).map(k => [k, total(everything.filter(i => i.kind === k))] as const).filter(k => k[1]).sort((a, b) => b[1] - a[1])
  const sharing = s.members.filter(m => s.familyMoney.some(f => f.memberId === m.id)), quiet = s.members.filter(m => !sharing.includes(m))
  return (
    <Screen title="Investments" tabs foot={<a className="btn" href="#/money-new">Add an investment</a>}>
      {everything.length > 0 && (
        <div className="wealth">
          <div className="wealthsum">
            <small>{sharing.length ? 'You and your family' : 'Your investments'}</small>
            <b>{rupee(sum)}</b>
            <span>{rupee(put)} invested</span><Gain l={everything} />
          </div>
          <dl className="kinds">{kinds.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{rupee(v)}</dd><i aria-hidden="true"><i style={{ width: `${(v / kinds[0][1]) * 100}%` }} /></i></div>)}</dl>
        </div>
      )}
      {sharing.length > 0 && <h2>By person</h2>}
      <div className="people">
        <Holder mine name={s.name || 'You'} sub="Your investments" items={s.money} empty="Nothing added yet. Add gold, mutual funds, shares, deposits and more." />
        {sharing.map(m => <Holder key={m.id} name={m.name} sub={m.relation} items={s.familyMoney.find(f => f.memberId === m.id)!.items} empty="" />)}
      </div>
      {quiet.length > 0 && <p className="hint">{quiet.map(m => first(m.name)).join(', ')} {quiet.length === 1 ? 'has' : 'have'} not shared any investments with you yet. They can do it from Investments in their own Vault account.</p>}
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
    ['Type', i.kind], ['Invested', rupee(i.invested)], ['Value today', i.value === null ? 'Not given' : rupee(i.value)], [KINDS[i.kind] ?? 'Quantity', i.quantity],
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
      <div className="amount"><small>{i.value === null ? 'Invested' : 'Value today'}</small><b>{rupee(worth(i))}</b><Gain l={[i]} /></div>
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
          await api.saveInvestment({ kind, name: f.name.trim(), invested: Number(invested), value: value ? Number(value) : null, date: f.date || null, quantity: f.quantity?.trim() || null, note: f.note.trim() || null, shared }, id)
          await refresh()
          go(back)
        } catch (x) { setErr((x as Error).message); setBusy(false) }
      }}>
        <Field label="Type"><select required value={kind} onChange={e => setKind(e.target.value)}><option value="" disabled>Choose one</option>{Object.keys(KINDS).map(k => <option key={k}>{k}</option>)}</select></Field>
        <Field label="Name"><input name="name" required maxLength={80} autoComplete="off" defaultValue={was?.name} placeholder={kind === 'Gold or silver' ? 'Gold coins' : kind === 'Mutual fund' ? 'Nifty index fund' : ''} /></Field>
        <Field label="Amount invested (₹)"><input required inputMode="numeric" autoComplete="off" maxLength={10} value={invested} onChange={e => setInvested(digits(e.target.value))} /></Field>
        <Field label="Value today (₹)" hint="Leave it empty if you do not know."><input inputMode="numeric" autoComplete="off" maxLength={10} value={value} onChange={e => setValue(digits(e.target.value))} /></Field>
        {KINDS[kind] && <Field key={kind} label={KINDS[kind]}><input name="quantity" maxLength={40} autoComplete="off" defaultValue={was?.kind === kind ? was.quantity ?? '' : ''} placeholder={kind === 'Gold or silver' ? '20 grams' : ''} /></Field>}
        <Field label="Date of investment"><input name="date" type="date" max={TODAY} defaultValue={was?.date ?? ''} /></Field>
        <Field label="Note"><textarea name="note" rows={3} maxLength={500} defaultValue={was?.note ?? ''} /></Field>
        <fieldset><legend>Who can see it</legend>
          {s.family.length === 0 ? <p className="banner"><Icon n="lock" /><span>Only you. To share it, ask your family member to add your mobile number in their Family page.</span></p> : (
            <div className="tray">{s.family.map(f => <label className="row" key={f.memberId}><span className="grow"><b>{f.ownerName}</b><small>You are their {f.relation.toLowerCase()}</small></span>
              <input type="checkbox" checked={shared.includes(f.memberId)} onChange={() => setShared(l => l.includes(f.memberId) ? l.filter(x => x !== f.memberId) : [...l, f.memberId])} /></label>)}</div>
          )}
        </fieldset>
      </form>
    </Screen>
  )
}
