import { useEffect, useState } from 'react'
import { motion } from 'motion/react'
import { day, fmt, go, names, rupee, TODAY, useStore, type FamilyView, type Item, type Member, type Who } from './store'
import * as api from './api'
import { toBase64 } from './crypto'
import { Doc, Field, Hold, Icon, Screen, Seal, Tile } from './ui'
import { DebtCard } from './bankloans'
import { memberSheet, sharedTotal, signed } from './money'
import { worth } from './networth'
import { accessChange, changeAccess, matches } from './vault'

const yourName = () => { try { return localStorage.getItem('vault-your-name') ?? '' } catch { return '' } }
const when = (utc?: string | null) => (utc ? fmt(day(utc)) : '')

// Owner side

const FIRST = 3 // files shown on a person's card before "Show more"

const letters = (name: string) => name.split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase()

/** ₹6.15 lakh, where there is no room for ₹6,15,000. */
const short = (n: number) => n >= 1e7 ? `₹${+(n / 1e7).toFixed(2)} Cr` : n >= 1e5 ? `₹${+(n / 1e5).toFixed(1)} L` : rupee(n)

/** One person, with the files they can open. "Later" is when Vault releases them. */
function Person({ m }: { m: Member }) {
  const { s } = useStore()
  const [all, setAll] = useState(false)
  const files = s.items.filter(i => i.who !== 'me' && i.members.includes(m.id)).sort((a, b) => Number(a.who === 'after') - Number(b.who === 'after'))
  const invested = sharedTotal(s, m.id)
  const now = files.filter(i => i.who === 'now').length, later = files.length - now
  return (
    <section className="panel access famcard" aria-label={m.name}>
      <header>
        <span className="initials" aria-hidden="true">{letters(m.name)}</span>
        <span className="grow"><b>{m.name}</b><small>{m.relation}{m.joined ? '' : ', not joined yet'}</small></span>
        <a className="btn ghost small" href={'#/access/' + m.id} aria-label={'Give access to ' + m.name}>Give access</a>
      </header>
      {files.length === 0 ? <p className="hint">No files shared yet.</p> : <>
        <span className="shares">
          {now > 0 && <span className="pill confirmed"><b>{now}</b> shared now</span>}
          {later > 0 && <span className="pill info"><b>{later}</b> kept for later</span>}
        </span>
        <ul className="todo">{files.slice(0, all ? undefined : FIRST).map(i => <li key={i.id}><a href={'#/item/' + i.id}><Tile kind={i.kind} sealed={i.sealed} /><span className="grow"><b>{i.title}</b><small>{i.type}</small></span><small className={'when ' + i.who}>{i.who === 'now' ? 'Now' : 'Later'}</small></a></li>)}</ul>
        {files.length > FIRST && <button className="textlink" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Show less' : `Show ${files.length - FIRST} more`}</button>}
      </>}
      {invested !== undefined && <a className="invested" href="#/money"><Icon n="chart" size={20} /><span className="grow">Shared investments</span><b>{rupee(invested)}</b></a>}
    </section>
  )
}

const ReleaseRow = () => {
  const { s } = useStore()
  return (
    <>
      <h2>Release settings</h2>
      <a className="tray row" href="#/release">
        <Icon n="clock" />
        <span className="grow"><b>{s.release.days}-day waiting period</b><small>{s.release.trusted.length ? `Trusted: ${names(s, s.release.trusted)}. 2 must agree.` : 'No trusted people picked yet. Nothing can be released until you pick them.'}</small></span>
        <Icon n="next" />
      </a>
    </>
  )
}
const NoOne = () => <p className="empty">No one here yet. Add the people you would want to have your files, now or later.</p>

/** The web application has room for everyone side by side. */
export function FamilyCards() {
  const { s } = useStore()
  return (
    <Screen title="Family members" back="/home" tabs foot={<a className="btn" href="#/invite">Invite a family member</a>}>
      {s.members.length === 0 && <NoOne />}
      {s.members.length > 1 && s.items.length > 0 && <a className="btn ghost forall" href="#/access">Give access to several members</a>}
      <div className="people">{s.members.map(m => <Person key={m.id} m={m} />)}</div>
      <ReleaseRow />
    </Screen>
  )
}

const TABS = [['files', 'Files'], ['money', 'Investments'], ['access', 'Give access']]
/** The mobile app shows one person at a time: their files, what they share with you, and what you let them open. */
export function Family() {
  const { s, up } = useStore()
  const m = s.members.find(x => x.id === s.familyAt?.id), tab = s.familyAt?.tab ?? 'files'
  const picks = usePicks(m?.id ?? '', () => {}), everyone = useEveryone(() => {})
  if (!s.members.length) return <Screen title="Family members" back="/home" tabs foot={<a className="btn" href="#/invite">Invite a family member</a>}><NoOne /></Screen>
  const show = (at: { id?: string; tab?: string }) => { picks.reset(); everyone.reset(); up({ familyAt: { id: m?.id, tab, ...at } }) }
  const chooser = (
    <div className="chooser" role="group" aria-label="Choose a person">
      <button aria-pressed={!m} onClick={() => show({ id: undefined })}><i aria-hidden="true"><Icon n="family" size={24} /></i><span>All</span></button>
      {s.members.map(x => <button key={x.id} aria-pressed={x === m} onClick={() => show({ id: x.id })}><i aria-hidden="true">{letters(x.name)}</i><span>{x.name.split(' ')[0]}</span></button>)}
      <a href="#/invite"><i aria-hidden="true"><Icon n="plus" size={22} /></i><span>Invite</span></a>
    </div>
  )
  if (!m) return <Screen title="Family members" back="/home" tabs foot={everyone.foot}>{chooser}{everyone.body}<ReleaseRow /></Screen>
  const first = m.name.split(' ')[0]
  const files = s.items.filter(i => i.who !== 'me' && i.members.includes(m.id)).sort((a, b) => Number(a.who === 'after') - Number(b.who === 'after'))
  const now = files.filter(i => i.who === 'now').length
  const money = s.familyMoney.find(x => x.memberId === m.id)?.items ?? [], debts = s.familyDebts.find(x => x.memberId === m.id)?.items ?? [], sum = memberSheet(s, m.id)
  return (
    <Screen title="Family members" back="/home" tabs foot={tab === 'access' ? picks.foot : undefined}>
      {chooser}
      <section className="famhero" aria-label={m.name}>
        <p><b>{m.name}</b><span>{m.relation}{m.joined ? '' : ', not joined yet'}</span></p>
        <dl><div><dt>Files now</dt><dd>{now}</dd></div><div><dt>Files later</dt><dd>{files.length - now}</dd></div><div><dt>Investments</dt><dd>{money.length ? short(sum.assets) : 'None'}</dd></div></dl>
      </section>
      <div className="tabs2" role="group" aria-label={`Show for ${first}`}>{TABS.map(([k, label]) => <button key={k} aria-pressed={tab === k} onClick={() => show({ tab: k })}>{label}</button>)}</div>
      {tab === 'files' && (files.length === 0 ? <div className="empty"><p>You have not given {first} any files yet.</p><button className="textlink" onClick={() => show({ tab: 'access' })}>Give access</button></div> : (
        <div className="tray">{files.map(i => <a className="row" key={i.id} href={'#/item/' + i.id}><Tile kind={i.kind} sealed={i.sealed} /><span className="grow"><b>{i.title}</b><small>{i.type}</small></span><span className={'pill ' + (i.who === 'now' ? 'confirmed' : 'info')}>{i.who === 'now' ? 'Now' : 'Later'}</span></a>)}</div>
      ))}
      {tab === 'money' && (money.length + debts.length === 0 ? <p className="empty">{first} has not shared any investments with you. They can do it from Investments in their own Vault account.</p> : <>
        <div className="ledger"><span><small>Net worth</small><b>{signed(sum.net)}</b></span><span><small>Liabilities</small><b>{rupee(sum.debts)}</b></span></div>
        {money.length > 0 && <div className="tray">{money.map(i => <a className="row" key={i.id} href={'#/money-item/' + i.id}><span className="grow"><b>{i.name}</b><small>{i.kind}{i.quantity ? ', ' + i.quantity : ''}</small></span><b className="amt">{rupee(worth(i))}</b></a>)}</div>}
        {debts.map(l => <DebtCard key={l.id} l={l} />)}
      </>)}
      {tab === 'access' && picks.body}
      {tab !== 'access' && <ReleaseRow />}
    </Screen>
  )
}

/** Every file on one page, to give one person access or take it away. A file has one timing for everyone who sees it. */
function usePicks(id: string, done: () => void) {
  const { s, refresh } = useStore()
  const m = s.members.find(x => x.id === id)
  const first = m?.name.split(' ')[0] ?? ''
  const has = (i: Item) => i.who !== 'me' && i.members.includes(id)
  const [set, setSet] = useState<Record<string, Who>>({}) // only what was changed: 'me' takes access away
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [saved, setSaved] = useState(false)
  const reset = () => { setSet({}); setQ(''); setErr(''); setSaved(false) }
  const others = (i: Item) => i.who === 'me' ? [] : i.members.filter(x => x !== id)
  const on = (i: Item) => (i.id in set ? set[i.id] !== 'me' : has(i))
  const put = (i: Item, to?: Who) => setSet(({ [i.id]: _, ...rest }) => (to ? { ...rest, [i.id]: to } : rest))
  const flip = (i: Item) => { setSaved(false); return on(i) ? put(i, has(i) ? 'me' : undefined) : put(i, has(i) ? undefined : others(i).length ? i.who : 'now') }
  const changed = s.items.filter(i => i.id in set)
  const save = async () => {
    setBusy(true); setErr('')
    try {
      for (const i of changed) {
        const ids = set[i.id] === 'me' ? others(i) : [...others(i), id]
        await changeAccess(i, !ids.length ? 'me' : set[i.id] === 'me' ? i.who : set[i.id], ids, s.members)
      }
      await refresh()
      reset(); setSaved(true); setBusy(false)
      done()
    } catch (e) { setErr((e as Error).message); setSet({}); setBusy(false); await refresh().catch(() => {}) } // show what was saved before it failed
  }
  const shown = s.items.filter(i => matches(i, q))
  const foot = <><p role="alert" className="err">{err}</p><button className="btn" disabled={!changed.length || busy} onClick={save}>{busy ? 'Saving…' : changed.length ? `Save ${changed.length} ${changed.length === 1 ? 'change' : 'changes'}` : saved ? 'Saved' : 'Save'}</button></>
  const body = (
    <>
      <p>Tick a file to give {first} access. Untick it to take access away.</p>
      {m && !m.joined && <p className="hint">{first} has not joined Vault yet. They can open these files after they sign up with their mobile number.</p>}
      {s.items.length === 0 && <p className="empty">Your vault is empty. <a href="#/add">Add a file</a> first.</p>}
      {s.items.length > 6 && <label className="search"><Icon n="search" size={18} /><input type="search" placeholder="Search your files" aria-label="Search your files" value={q} onChange={e => setQ(e.target.value)} /></label>}
      {s.items.length > 0 && shown.length === 0 && <p className="empty">No files match.</p>}
      <div className="tray picks">
        {shown.map(i => {
          const with_ = others(i), yes = on(i), when = i.id in set && set[i.id] !== 'me' ? set[i.id] : i.who
          return (
            <div className="row" key={i.id}>
              <label className="grow pick">
                <input type="checkbox" checked={yes} disabled={busy} onChange={() => flip(i)} />
                <span className="grow"><b>{i.title}</b><small>{with_.length ? `Also with ${names(s, with_)}` : yes ? `Only ${first}` : 'Only you'}</small></span>
              </label>
              {yes && (with_.length ? <small className={'when ' + when}>{when === 'now' ? 'Now' : 'Later'}</small>
                : <select aria-label={`When ${first} can open ${i.title}`} disabled={busy} value={when} onChange={e => put(i, has(i) && e.target.value === i.who ? undefined : e.target.value as Who)}><option value="now">Now</option><option value="after">Later</option></select>)}
            </div>
          )
        })}
      </div>
      <p className="hint">Later means after your death, when Vault releases it. To change the time of a file that others also have, open the file and tap Give access.</p>
    </>
  )
  return { foot, body, reset }
}

/** Every file with every person under it, so one file can be given to several people at once. */
function useEveryone(done: () => void) {
  const { s, refresh } = useStore()
  const [set, setSet] = useState<Record<string, { who: Who; ids: string[] }>>({}) // only what was changed
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [saved, setSaved] = useState(false)
  const reset = () => { setSet({}); setQ(''); setErr(''); setSaved(false) }
  const at = (i: Item) => set[i.id] ?? { who: i.who, ids: i.who === 'me' ? [] : i.members }
  const put = (i: Item, ids: string[], when?: Who) => { setSaved(false); setSet(({ [i.id]: _, ...rest }) => { const c = accessChange(i, ids, when); return c ? { ...rest, [i.id]: c } : rest }) }
  const changed = s.items.filter(i => i.id in set), shown = s.items.filter(i => matches(i, q)), all = s.members.map(m => m.id)
  const save = async () => {
    setBusy(true); setErr('')
    try {
      for (const i of changed) await changeAccess(i, set[i.id].who, set[i.id].ids, s.members)
      await refresh()
      reset(); setSaved(true); setBusy(false)
      done()
    } catch (e) { setErr((e as Error).message); setSet({}); setBusy(false); await refresh().catch(() => {}) } // show what was saved before it failed
  }
  const foot = <><p role="alert" className="err">{err}</p><button className="btn" disabled={!changed.length || busy} onClick={save}>{busy ? 'Saving…' : changed.length ? `Save ${changed.length} ${changed.length === 1 ? 'change' : 'changes'}` : saved ? 'Saved' : 'Save'}</button></>
  const body = (
    <>
      {s.items.length === 0 && <p className="empty">Your vault is empty. <a href="#/add">Add a file</a> first.</p>}
      {s.items.length > 6 && <label className="search"><Icon n="search" size={18} /><input type="search" placeholder="Search your files" aria-label="Search your files" value={q} onChange={e => setQ(e.target.value)} /></label>}
      {s.items.length > 0 && shown.length === 0 && <p className="empty">No files match.</p>}
      <div className="everyone">{shown.map(i => {
        const { who, ids } = at(i), keep = who === 'me' ? i.who : who, full = ids.length === all.length
        return (
          <section className="panel" key={i.id} aria-label={i.title}>
            <header>
              <Tile kind={i.kind} sealed={i.sealed} />
              <span className="grow"><b>{i.title}</b><small>{ids.length ? `${ids.length} of ${all.length} can open` : 'Only you'}</small></span>
              {ids.length > 0 && <select aria-label={`When they can open ${i.title}`} disabled={busy} value={who} onChange={e => put(i, ids, e.target.value as Who)}><option value="now">Now</option><option value="after">Later</option></select>}
            </header>
            <div className="give" role="group" aria-label={`Who can open ${i.title}`}>
              {all.length > 1 && <button aria-pressed={full} disabled={busy} onClick={() => put(i, full ? [] : all, keep)}>Everyone</button>}
              {s.members.map(m => { const on = ids.includes(m.id); return <button key={m.id} aria-pressed={on} disabled={busy} onClick={() => put(i, on ? ids.filter(x => x !== m.id) : [...ids, m.id], keep)}>{on && <Icon n="check" size={15} />}{m.name.split(' ')[0]}</button> })}
            </div>
          </section>
        )
      })}</div>
    </>
  )
  return { foot: changed.length || saved || err ? foot : undefined, body, reset }
}

/** The same ticks on a page of their own, for the web application. Without a person it is for everyone. */
export function Access({ id }: { id: string }) {
  const { s } = useStore()
  const m = s.members.find(x => x.id === id), picks = usePicks(id, () => go('/family')), everyone = useEveryone(() => go('/family'))
  if (!id && s.members.length) return <Screen title="Give access" back="/family" foot={everyone.foot}>{everyone.body}</Screen>
  if (!m) return <Screen title="Give access" back="/family"><p className="empty">We could not find this person.</p></Screen>
  return <Screen title={`Files ${m.name.split(' ')[0]} can open`} back="/family" foot={picks.foot}>{picks.body}</Screen>
}

export function Invite() {
  const { refresh } = useStore()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  return (
    <Screen title="Invite a family member" back="/family" foot={<><p role="alert" className="err">{err}</p><button className="btn" form="invite" disabled={busy}>{busy ? 'Adding…' : 'Add to my family'}</button></>}>
      <form id="invite" className="stack" onSubmit={async e => {
        e.preventDefault()
        const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>
        setBusy(true); setErr('')
        try {
          await api.inviteMember({ name: f.name, relation: f.relation, phone: f.phone, yourName: f.yourName })
          try { localStorage.setItem('vault-your-name', f.yourName) } catch { /* private mode: ask again next time */ }
          await refresh()
          go('/family')
        } catch (x) { setErr((x as Error).message); setBusy(false) }
      }}>
        <Field label="Name"><input name="name" required maxLength={80} autoComplete="off" /></Field>
        <Field label="Relationship">
          <select name="relation" required defaultValue="">
            <option value="" disabled>Choose one</option>
            {['Wife', 'Husband', 'Son', 'Daughter', 'Mother', 'Father', 'Brother', 'Sister', 'Other'].map(r => <option key={r}>{r}</option>)}
          </select>
        </Field>
        <Field label="Mobile number" hint="Ask them to sign up with this number.">
          <input name="phone" type="tel" inputMode="numeric" required pattern="[6-9][0-9]{9}" maxLength={10} title="A 10-digit Indian mobile number" />
        </Field>
        <Field label="Your name"><input name="yourName" required maxLength={80} autoComplete="name" defaultValue={yourName()} /></Field>
      </form>
    </Screen>
  )
}

export function Release() {
  const { s, refresh } = useStore()
  const [days, setDays] = useState(s.release.days)
  const [trusted, setTrusted] = useState(s.release.trusted)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const full = trusted.length >= 3
  const save = async () => {
    setBusy(true); setErr('')
    try { await api.putRelease(days, trusted); await refresh(); go('/family') } catch (e) { setErr((e as Error).message); setBusy(false) }
  }
  return (
    <Screen title="Release settings" back="/family"
      foot={<><p role="alert" className="err">{err}</p><button className="btn" disabled={trusted.length < 2 || busy} onClick={save}>{busy ? 'Saving…' : 'Save'}</button></>}>
      <fieldset><legend>Waiting period</legend>
        <p>You can cancel a claim at any time in this period.</p>
        <div className="seg">
          {[7, 14, 30].map(d => <label key={d}><input type="radio" name="days" checked={days === d} onChange={() => setDays(d)} />{d} days</label>)}
        </div>
      </fieldset>
      <fieldset><legend>Trusted people</legend>
        <p>Two of them must confirm your death before anything is released.</p>
        {s.members.length < 2 && <p className="banner"><Icon n="family" /><span>You need at least 2 family members first. <a href="#/invite">Invite a family member</a>.</span></p>}
        <div className="tray">
          {s.members.map(m => {
            const on = trusted.includes(m.id)
            return (
              <label className="row" key={m.id}>
                <span className="grow"><b>{m.name}</b><small>{m.relation}</small></span>
                <input type="checkbox" checked={on} disabled={!on && full} onChange={() => setTrusted(t => (on ? t.filter(x => x !== m.id) : [...t, m.id]))} />
              </label>
            )
          })}
        </div>
        <p className="hint" aria-live="polite">{trusted.length < 2 ? 'Pick at least 2 people.' : full ? 'You have picked 3, the most allowed.' : `${trusted.length} picked.`}</p>
      </fieldset>
    </Screen>
  )
}

export function Alert() {
  const { s, refresh } = useStore()
  const [err, setErr] = useState('')
  useEffect(() => { refresh().catch(() => {}) }, [])
  const c = s.alert
  if (!c) return <Screen title="Death reported" back="/home"><p className="empty">No one has reported your death. There is nothing to cancel.</p></Screen>
  const cancel = async () => {
    setErr('')
    try { await api.cancelMyClaim(); go('/cancelled'); await refresh() } catch (e) { setErr((e as Error).message) }
  }
  return (
    <Screen title="Death reported" back="/home" tone="grave"
      foot={<><p role="alert" className="err">{err}</p><Hold onDone={cancel}>I'm alive, cancel this</Hold><p className="hint">Press and hold until the bar fills.</p></>}>
      <Icon n="alert" size={40} />
      <p className="lead"><b>{c.claimantName}</b> ({c.relation.toLowerCase()}) told Vault on {when(c.raisedAt)} that you have died.</p>
      <p>Nothing has been shared. {c.stage === 'waiting'
        ? `Vault has approved the claim. Unless you cancel, the items you left for your family are released on ${when(c.releaseAt)}.`
        : `If you do nothing, Vault checks the death certificate from ${when(c.reviewAt)} and, after your ${c.days}-day waiting period, releases the items you left for your family.`}</p>
      <p>If you are reading this, please cancel the claim now.</p>
    </Screen>
  )
}

export const Cancelled = () => (
  <Screen tone="center" back="/home" foot={<a className="btn" href="#/home">Back to home</a>}>
    <Icon n="check" size={48} />
    <h1>Claim cancelled</h1>
    <p>Nothing was shared. Your vault is exactly as you left it.</p>
    <p>The person who reported it will see that you cancelled the claim.</p>
  </Screen>
)

// Family member side: the signed-in person, as seen by the owners who named them.

export const Paused = () => (
  <motion.p className="banner bad" initial={{ y: -16, opacity: 0 }} animate={{ y: 0, opacity: 1 }}>
    <Icon n="alert" /><span><b>Release is paused.</b> Vault has been told about a family dispute or a court order. Contact Vault support.</span>
  </motion.p>
)

/** The family this screen is about: the one in the address, or the first one. */
const useFamily = (id: string) => {
  const { s, refresh } = useStore()
  useEffect(() => { refresh().catch(() => {}) }, []) // a claim moves on without this person doing anything
  return s.family.find(f => f.memberId === id) ?? s.family[0]
}
const NoFamily = ({ title }: { title: string }) => <Screen title={title} back="/f/home"><p className="empty">No one has added your mobile number to their family yet.</p></Screen>
export const isOpen = (f: FamilyView) => !!f.claim && ['raised', 'review', 'waiting'].includes(f.claim.stage)

/** This person is trusted by the owner and has not yet confirmed the reported death. */
export const mustAgree = (f: FamilyView) => f.trusted && !!f.claim && !f.claim.agreed && ['raised', 'review'].includes(f.claim.stage)

export function Agree({ f }: { f: FamilyView }) {
  const { refresh } = useStore()
  const [err, setErr] = useState('')
  const c = f.claim!
  return (
    <div className="banner bad agree">
      <Icon n="alert" />
      <span>
        <span><b>{c.claimantName} has told Vault that {f.ownerName} has died.</b> You are one of the people {f.ownerName} trusted to confirm it. Agree only if you know it is true.</span>
        <Hold onDone={async () => { setErr(''); try { await api.agreeClaim(c.id); await refresh() } catch (e) { setErr((e as Error).message) } }}>I agree, it is true</Hold>
        <small>Press and hold until the bar fills.</small>
        <span role="alert" className="err">{err}</span>
      </span>
    </div>
  )
}

export function FHome() {
  const { s, refresh } = useStore()
  useEffect(() => { refresh().catch(() => {}) }, [])
  return (
    <Screen title="Shared with you" back="/home">
      {s.family.length === 0 && <p className="empty">Nobody has added you to their family yet. When they do, what they share with you will show up here.</p>}
      {s.family.map(f => {
        const c = f.claim
        const now = f.items.filter(i => i.who === 'now')
        return (
          <section key={f.memberId} className="stack">
            <h2>{f.ownerName}</h2>
            {c?.paused && <Paused />}
            {mustAgree(f) && <Agree f={f} />}
            {c && isOpen(f) && <a className="banner" href={(c.stage === 'waiting' ? '#/f/waiting/' : '#/f/claim/') + f.memberId}><Icon n="clock" /><span><b>{c.mine ? 'Your claim is in progress.' : 'A claim is in progress.'}</b> See where it is.</span></a>}
            {c?.stage === 'cancelled' && <a className="banner" href={'#/f/claim/' + f.memberId}><Icon n="check" /><span><b>The claim was cancelled.</b> {f.ownerName} told Vault they are alive.</span></a>}
            {c?.stage === 'released' && <a className="banner" href={'#/f/released/' + f.memberId}><Icon n="eye" /><span><b>Items have been released to you.</b> Open them.</span></a>}
            {now.length === 0 ? <p className="empty">Nothing is shared with you yet.</p> : (
              <div className="tray">{now.map(i => <a className="row" key={i.id} href={'#/f/item/' + i.id}><Doc sealed={i.sealed} /><span className="grow"><b>{i.title}</b><small>{i.type}</small></span><Icon n="next" /></a>)}</div>
            )}
            {f.claim?.stage !== 'released' && !isOpen(f) && <a className="banner" href="#/money"><Icon n="chart" /><span><b>Share your investments.</b> Let {f.ownerName} see your gold, mutual funds and more.</span></a>}
            {!isOpen(f) && c?.stage !== 'released' && <a className="textlink quiet" href={'#/f/report/' + f.memberId}>Report the death of {f.ownerName}</a>}
          </section>
        )
      })}
    </Screen>
  )
}

export function FReport({ id }: { id: string }) {
  const { up } = useStore()
  const f = useFamily(id)
  if (!f) return <NoFamily title="Report a death" />
  if (isOpen(f) || f.claim?.stage === 'released') return <Screen title="Report a death" back="/f/home"><p className="empty">A claim for {f.ownerName} already exists.</p><a className="btn" href={'#/f/claim/' + f.memberId}>See the claim</a></Screen>
  return (
    <Screen title="Report a death" back="/f/home" tone="grave" foot={<button className="btn" form="report">Continue</button>}>
      <form id="report" className="stack" onSubmit={e => {
        e.preventDefault()
        up({ report: { memberId: f.memberId, date: new FormData(e.currentTarget).get('date') as string } })
        go('/f/certificate')
      }}>
        <p>We are so sorry for your loss. We need just two things from you, the date and the death certificate, and we will handle both with care.</p>
        <dl className="facts">
          <div><dt>Who has died</dt><dd>{f.ownerName}</dd></div>
          <div><dt>Your relationship to them</dt><dd>{f.relation}</dd></div>
        </dl>
        <Field label="Date of death"><input name="date" type="date" required max={TODAY} /></Field>
        <p className="hint">{f.ownerName} is alerted at once and can cancel this if it is a mistake.</p>
      </form>
    </Screen>
  )
}

export function FCert() {
  const { s, up, refresh } = useStore()
  const [file, setFile] = useState<File>()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const r = s.report
  if (!r) return <Screen title="Upload the death certificate" back="/f/home"><p className="empty">Start from Report a death.</p></Screen>
  const submit = async () => {
    if (!file) return
    setBusy(true); setErr('')
    try {
      await api.raiseClaim(r.memberId, { dateOfDeath: r.date, certName: file.name, certType: file.type || 'application/octet-stream', cert: toBase64(new Uint8Array(await file.arrayBuffer())) })
      await refresh()
      go('/f/claim/' + r.memberId)
      up({ report: undefined })
    } catch (e) { setErr((e as Error).message); setBusy(false) }
  }
  return (
    <Screen title="Upload the death certificate" back={'/f/report/' + r.memberId} tone="grave"
      foot={<><p role="alert" className="err">{err}</p><button className="btn" disabled={!file || busy} onClick={submit}>{busy ? 'Sending…' : 'Submit claim'}</button></>}>
      <p>A photo or a PDF of the certificate issued by the municipal office, up to 8 MB. Vault reviewers see the certificate. They never see what is inside the vault.</p>
      <label className="drop">
        <Icon n={file ? 'check' : 'upload'} size={28} />
        <b>{file?.name ?? 'Photograph or upload the certificate'}</b>
        <input type="file" className="sr" accept="image/*,application/pdf" onChange={e => {
          const x = e.target.files?.[0]
          if (x && x.size > 8 * 1024 * 1024) { setErr(`${x.name} is larger than 8 MB.`); return }
          setErr(''); setFile(x)
        }} />
      </label>
    </Screen>
  )
}

const AT: Record<api.Stage, number> = { cancelled: -1, raised: 1, review: 2, waiting: 3, released: 5 }

export function FClaim({ id }: { id: string }) {
  const f = useFamily(id)
  if (!f) return <NoFamily title="Claim" />
  const c = f.claim
  const at = c ? AT[c.stage] : -1
  const first = f.ownerName.split(' ')[0]
  const steps: [string, string][] = [
    ['Claim received', 'We have the certificate.'],
    [`${first} is alerted`, c?.stage === 'raised' ? `If this is a mistake, they can cancel it. Vault starts checking on ${when(c.reviewAt)}.` : 'If this is a mistake, they can cancel it.'],
    ['Vault checks the certificate', `Two reviewers approve, and two trusted people agree. ${c ? Math.min(2, c.agreedCount) : 0} of 2 have agreed.`],
    ['Waiting period', `${f.days} days`],
    ['Items released', 'You see only what was left for you.'],
  ]
  return (
    <Screen title="Claim received" back="/f/home" tone="grave" foot={c?.stage === 'waiting' ? <a className="btn" href={'#/f/waiting/' + f.memberId}>See the release date</a> : c?.stage === 'released' ? <a className="btn" href={'#/f/released/' + f.memberId}>Open released items</a> : undefined}>
      {c?.paused && <Paused />}
      {!c && <p className="empty">No one has reported anything about {f.ownerName}.</p>}
      {c?.stage === 'cancelled' && <p className="banner"><Icon n="check" /><span><b>The claim was cancelled.</b> {f.ownerName} told Vault they are alive. Nothing was shared.</span></p>}
      {c?.needsMore && at === 2 && (c.mine ? <MoreDoc id={c.id} /> : <p className="banner bad"><Icon n="alert" /><span><b>Vault needs one more document.</b> {c.claimantName} has been asked to send it.</span></p>)}
      {at > 0 && (
        <ol className="steps">
          {steps.map(([t, sub], i) => <li key={t} className={i < at ? 'done' : i === at ? 'now' : ''} aria-current={i === at ? 'step' : undefined}><b>{t}</b><small>{sub}</small></li>)}
        </ol>
      )}
    </Screen>
  )
}

function MoreDoc({ id }: { id: string }) {
  const { refresh } = useStore()
  const [file, setFile] = useState<File>()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const sendIt = async () => {
    if (!file) return
    setBusy(true); setErr('')
    try {
      await api.addClaimDocument(id, { name: file.name, type: file.type || 'application/octet-stream', file: toBase64(new Uint8Array(await file.arrayBuffer())) })
      await refresh()
    } catch (e) { setErr((e as Error).message); setBusy(false) }
  }
  return (
    <div className="stack">
      <p className="banner bad"><Icon n="alert" /><span><b>We need one more document.</b> We could not verify the certificate. Please add a hospital or crematorium record, up to 8 MB.</span></p>
      <label className="drop">
        <Icon n={file ? 'check' : 'upload'} size={28} />
        <b>{file?.name ?? 'Photograph or upload the record'}</b>
        <input type="file" className="sr" accept="image/*,application/pdf" onChange={e => {
          const x = e.target.files?.[0]
          if (x && x.size > 8 * 1024 * 1024) { setErr(`${x.name} is larger than 8 MB.`); return }
          setErr(''); setFile(x)
        }} />
      </label>
      <button className="btn" disabled={!file || busy} onClick={sendIt}>{busy ? 'Sending…' : 'Send the document'}</button>
      <p role="alert" className="err">{err}</p>
    </div>
  )
}

export function FWaiting({ id }: { id: string }) {
  const f = useFamily(id)
  if (!f) return <NoFamily title="Waiting period" />
  const c = f.claim
  if (c?.stage !== 'waiting' || !c.releaseAt) {
    return <Screen title="Waiting period" back={'/f/claim/' + f.memberId}><p className="empty">{c?.stage === 'released' ? 'The waiting period is over.' : 'The waiting period starts after Vault approves the claim.'}</p>{c?.stage === 'released' && <a className="btn" href={'#/f/released/' + f.memberId}>Open released items</a>}</Screen>
  }
  const left = Math.max(0, Math.ceil((new Date(c.releaseAt.endsWith('Z') ? c.releaseAt : c.releaseAt + 'Z').getTime() - Date.now()) / 86_400_000))
  return (
    <Screen title="Waiting period" back={'/f/claim/' + f.memberId} tone="center grave">
      {c.paused && <Paused />}
      <svg className="ring" viewBox="0 0 120 120" role="img" aria-label={`${left} days left`}>
        <circle cx="60" cy="60" r="52" />
        <circle cx="60" cy="60" r="52" pathLength="100" strokeDasharray="100" strokeDashoffset={100 - Math.min(100, (left / f.days) * 100)} />
        <text x="60" y="62" textAnchor="middle">{left}</text>
        <text x="60" y="80" textAnchor="middle" className="unit">{left === 1 ? 'day left' : 'days left'}</text>
      </svg>
      <p className="lead">{c.paused ? <>Release was set for <b>{when(c.releaseAt)}</b>, and is paused.</> : <>Items will be released on <b>{when(c.releaseAt)}</b>.</>}</p>
      <p>Vault approved the claim. {f.ownerName} chose a {f.days}-day wait before anything is shared.</p>
    </Screen>
  )
}

export function FReleased({ id }: { id: string }) {
  const f = useFamily(id)
  if (!f) return <NoFamily title="Items released" />
  const mine = f.items.filter(i => i.who === 'after')
  if (f.claim?.stage !== 'released') return <Screen title="Items released" back="/f/home"><p className="empty">Nothing has been released yet.</p></Screen>
  return (
    <Screen title="Items released" back="/f/home" tone="grave">
      <p>{mine.length === 0 ? `${f.ownerName} did not leave any items for you.` : `${f.ownerName} left ${mine.length === 1 ? 'this item for you. Only the people they chose can see it.' : `these ${mine.length} items for you. Only the people they chose can see them.`}`}</p>
      <div className="tray">
        {mine.map((i, n) => (
          <motion.a className="row" key={i.id} href={'#/f/item/' + i.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: n * 0.06 }}>
            <span className="lift"><Doc />{i.sealed && <motion.span initial={{ y: 0, opacity: 1 }} animate={{ y: -12, opacity: 0 }} transition={{ delay: 0.5 + n * 0.06, duration: 0.5 }}><Seal size={22} /></motion.span>}</span>
            <span className="grow"><b>{i.title}</b><small>{i.type}</small></span><Icon n="next" />
          </motion.a>
        ))}
      </div>
    </Screen>
  )
}
