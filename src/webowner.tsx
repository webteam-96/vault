import type { ReactNode } from 'react'
import { fmt, go, inDays, reminders, rupee, useStore, whoText, type State } from './store'
import { mustAgree } from './family'
import { owed } from './loans'
import { Icon, Status, Tile } from './ui'
import { Dash, Kpi, Notes, useRead, type Nav, type Note } from './web'

// The owner's side of the web application. Every screen but the overview is the mobile app's own screen,
// laid out for a wide page in styles.css, so both apps always do the same thing.

const NAV: [path: string, label: string, icon: string, also: string[]][] = [
  ['/home', 'Overview', 'home', []],
  ['/vault', 'My vault', 'vault', ['/item']],
  ['/add', 'Add a paper', 'plus', ['/photo', '/details', '/who', '/seal', '/saved']],
  ['/loans', 'Loans', 'loans', ['/loan-new', '/loan-sent', '/loan']],
  ['/family', 'Family', 'family', ['/invite', '/release']],
  ['/reminders', 'Reminders', 'clock', []],
  ['/f/home', 'Shared with me', 'eye', ['/f/report', '/f/certificate', '/f/claim', '/f/waiting', '/f/released', '/f/item']],
]
const SOON = 30
const days = (date: string) => Math.round((Date.parse(date) - Date.now()) / 864e5)

const notesOf = (s: State): Note[] => [
  ...(s.alert ? [{ id: 'alert:' + s.alert.id, icon: 'alert', title: 'Your death has been reported', sub: `By ${s.alert.claimantName}. Open to cancel it`, go: () => go('/alert') }] : []),
  ...s.family.filter(mustAgree).map(f => ({ id: 'agree:' + f.claim!.id, icon: 'alert', title: `${f.ownerName}'s death has been reported`, sub: 'You are a trusted person. Open to confirm it', go: () => go('/f/home') })),
  ...s.partners.filter(p => p.status === 'invited').map(p => ({ id: 'partner:' + p.id, icon: 'eye', title: `${p.firm} asked to see your status`, sub: 'Allow or decline', go: () => go('/partners') })),
  ...s.loans.filter(l => l.status === 'disputed' && !l.repaid).map(l => ({ id: 'dispute:' + l.id, icon: 'alert', title: `${l.person} disputed a loan`, sub: rupee(l.amount), go: () => go('/loan/' + l.id) })),
  ...reminders(s).filter(r => days(r.date) <= SOON).map(r => ({ id: r.href + r.date, icon: 'clock', title: r.label, sub: `${r.sub}, ${inDays(r.date).toLowerCase()}`, go: () => go(r.href.slice(1)) })),
]

export function OwnerDash({ path, children }: { path: string; children: ReactNode }) {
  const { s, leave } = useStore()
  const [read, mark] = useRead()
  const notes = notesOf(s)
  const tab = path === '/notes' ? 'notes' : path === '/account' || path === '/profile' ? 'profile' : NAV.find(([p, , , also]) => p === path || also.includes(path))?.[0] ?? ''
  const nav: Nav[] = NAV.map(([p, label, icon]) => [p, label, icon])
  return (
    <Dash role="My vault" title={s.name ? `Namaste, ${s.name.split(' ')[0]}` : 'Namaste'} me={{ phone: s.phone ?? '', name: s.name ?? null, photo: s.photo ?? null }}
      unread={notes.filter(n => !read.includes(n.id)).length} nav={nav} tab={tab}
      onTab={t => go(t === 'notes' ? '/notes' : t === 'profile' ? '/account' : t)} onOut={async () => { await leave(); go('/signup') }}>
      {path === '/notes' ? <main><Notes notes={notes} read={read} mark={mark} /></main> : children}
    </Dash>
  )
}

export function OwnerHome() {
  const { s } = useStore()
  const next = reminders(s).slice(0, 5)
  const open = s.loans.filter(l => l.status !== 'confirmed' && !l.repaid)
  const urgent = notesOf(s).filter(n => /^(alert|agree|partner):/.test(n.id))
  return (
    <main>
      <div className="pagehead"><h1>Overview</h1><span className="pair"><a className="btn small" href="#/add">Add a paper</a><a className="btn ghost small" href="#/loan-new">Record a loan</a></span></div>
      {urgent.map(n => <button key={n.id} className={'banner' + (n.icon === 'alert' ? ' bad' : '')} onClick={n.go}><Icon n={n.icon} /><span><b>{n.title}.</b> {n.sub}.</span></button>)}
      <div className="kpis">
        <Kpi label="Papers" value={s.items.length} sub={`${s.items.filter(i => i.sealed).length} sealed`} icon="vault" onClick={() => go('/vault')} />
        <Kpi label="You have lent" value={rupee(owed(s, 'lent'))} sub="Not repaid yet" icon="loans" onClick={() => go('/loans')} />
        <Kpi label="You owe" value={rupee(owed(s, 'borrowed'))} sub="Not repaid yet" icon="loans" onClick={() => go('/loans')} />
        <Kpi label="Family" value={s.members.length} sub={`${s.release.trusted.length} trusted`} icon="family" onClick={() => go('/family')} />
      </div>
      <div className="grid3">
        <section className="panel">
          <div className="headrow"><h2>Coming up</h2><a href="#/reminders">See all</a></div>
          {next.length ? <ul className="todo">{next.map(r => <li key={r.href}><a href={r.href}><span className="grow"><b>{r.label}</b><small>{fmt(r.date)}</small></span><span className="pill info">{inDays(r.date)}</span></a></li>)}</ul>
            : <p className="hint">Nothing coming up.</p>}
        </section>
        <section className="panel">
          <div className="headrow"><h2>Newest papers</h2><a href="#/vault">See all</a></div>
          {s.items.length ? <ul className="todo">{s.items.slice(0, 5).map(i => <li key={i.id}><a href={'#/item/' + i.id}><Tile kind={i.kind} sealed={i.sealed} /><span className="grow"><b>{i.title}</b><small>{whoText(s, i)}</small></span></a></li>)}</ul>
            : <p className="hint">Your vault is empty.</p>}
        </section>
        <section className="panel">
          <div className="headrow"><h2>Loans to settle</h2><a href="#/loans">See all</a></div>
          {open.length ? <ul className="todo">{open.slice(0, 5).map(l => <li key={l.id}><a href={'#/loan/' + l.id}><span className="grow"><b>{l.person}</b><small>{l.dir === 'lent' ? 'You lent' : 'You borrowed'} {rupee(l.amount)}</small></span><Status v={l.status} /></a></li>)}</ul>
            : <p className="hint">Every loan is confirmed.</p>}
        </section>
      </div>
    </main>
  )
}
