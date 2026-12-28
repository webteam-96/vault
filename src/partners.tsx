import { useState } from 'react'
import { go, useStore, type Item } from './store'
import { answerPartner, sharePartnerFiles, type PartnerAsk } from './api'
import { Icon, Screen, Tile } from './ui'
import { matches } from './vault'

// The owner's side of partner access: which firms are allowed, and the files each one can open.

const FIRST = 4 // files shown on a firm's card before "Show more"
const SAYS = { active: 'You allowed this firm', invited: 'Waiting for your answer', declined: 'Not allowed' }

function Firm({ p }: { p: PartnerAsk }) {
  const { s, refresh } = useStore()
  const [all, setAll] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const files = s.items.filter(i => p.files.includes(i.id))
  const answer = async (allow: boolean) => {
    setBusy(true); setErr('')
    try { await answerPartner(p.id, allow); await refresh() } catch (e) { setErr((e as Error).message) }
    setBusy(false)
  }
  return (
    <section className="panel access" aria-label={p.firm}>
      <header>
        <span className="initials"><Icon n="briefcase" size={20} /></span>
        <span className="grow"><b>{p.firm}</b><small>{SAYS[p.status]}</small></span>
      </header>
      {p.status === 'active' ? <>
        {files.length === 0 ? <p className="hint">No files shared yet.</p> : <>
          <ul className="todo">{files.slice(0, all ? undefined : FIRST).map(i => <li key={i.id}><a href={'#/item/' + i.id}><Tile kind={i.kind} sealed={i.sealed} /><span className="grow"><b>{i.title}</b><small>{i.type}</small></span></a></li>)}</ul>
          {files.length > FIRST && <button className="textlink" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Show less' : `Show ${files.length - FIRST} more`}</button>}
        </>}
        <div className="pair"><button className="btn ghost" disabled={busy} onClick={() => answer(false)}>Stop sharing</button><a className="btn" href={'#/partner-access/' + p.id}>Give access</a></div>
      </> : (
        <div className="pair">{p.status === 'invited' && <button className="btn ghost" disabled={busy} onClick={() => answer(false)}>Decline</button>}<button className="btn" disabled={busy} onClick={() => answer(true)}>Allow</button></div>
      )}
      {err && <p role="alert" className="err">{err}</p>}
    </section>
  )
}

export function Partners() {
  const { s } = useStore()
  return (
    <Screen title="Partner access" back="/account">
      <p>A partner is a firm that helps you, such as your accountant. A firm you allow sees how many of your reminders are due soon, and can open only the files you choose.</p>
      {s.partners.length === 0 && <p className="empty">No firm has asked yet. Give your mobile number to your accountant or adviser. When they add you on Vault, their request shows here.</p>}
      <div className="people">{s.partners.map(p => <Firm key={p.id} p={p} />)}</div>
    </Screen>
  )
}

export function PartnerAccess({ id }: { id: string }) {
  const { s, refresh } = useStore()
  const p = s.partners.find(x => String(x.id) === id && x.status === 'active')
  const [on, setOn] = useState(() => new Set(p?.files))
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  if (!p) return <Screen title="Give access" back="/partners"><p className="empty">Allow this firm first, then choose its files.</p></Screen>
  const flip = (i: Item) => setOn(old => { const now = new Set(old); if (!now.delete(i.id)) now.add(i.id); return now })
  const changed = s.items.filter(i => on.has(i.id) !== p.files.includes(i.id)).length
  const save = async () => {
    setBusy(true); setErr('')
    try { await sharePartnerFiles(p.id, [...on]); await refresh(); go('/partners') } catch (e) { setErr((e as Error).message); setBusy(false) }
  }
  const shown = s.items.filter(i => matches(i, q))
  return (
    <Screen title="Files this firm can open" back="/partners"
      foot={<><p role="alert" className="err">{err}</p><button className="btn" disabled={!changed || busy} onClick={save}>{busy ? 'Saving…' : changed ? `Save ${changed} ${changed === 1 ? 'change' : 'changes'}` : 'Save'}</button></>}>
      <p>Tick a file to let {p.firm} open it. Untick it to take access away.</p>
      {s.items.length === 0 && <p className="empty">Your vault is empty. <a href="#/add">Add a file</a> first.</p>}
      {s.items.length > 6 && <label className="search"><Icon n="search" size={18} /><input type="search" placeholder="Search your files" aria-label="Search your files" value={q} onChange={e => setQ(e.target.value)} /></label>}
      {s.items.length > 0 && shown.length === 0 && <p className="empty">No files match.</p>}
      <div className="tray picks">
        {shown.map(i => (
          <div className="row" key={i.id}>
            <label className="grow pick">
              <input type="checkbox" checked={on.has(i.id)} disabled={busy || i.sealed} onChange={() => flip(i)} />
              <span className="grow"><b>{i.title}</b><small>{i.sealed ? 'Sealed, so it cannot be shared with a firm' : i.type}</small></span>
            </label>
          </div>
        ))}
      </div>
    </Screen>
  )
}
