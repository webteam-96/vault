import { useEffect, useState, type ReactNode } from 'react'
import { fmt, go, inDays, reminders, rupee, useStore, whoText, type State } from './store'
import { Agree, isOpen, mustAgree, Paused } from './family'
import { LOAN_STATUS, owed, statusOf } from './loans'
import { useStart } from './owner'
import { Icon, Status, Tile } from './ui'
import { Dash, initials, Kpi, Notes, useRead, type Nav, type Note } from './web'

// The owner's side of the web application. The pages in WEB_PAGES are made for a wide page; every other
// screen is the mobile app's own, laid out wider in styles.css. Both use the same data and actions.

const NAV: [path: string, label: string, icon: string, also: string[]][] = [
  ['/home', 'Overview', 'home', []],
  ['/vault', 'My vault', 'vault', ['/item']],
  ['/add', 'Add a file', 'plus', ['/photo', '/details', '/who', '/seal', '/saved']],
  ['/loans', 'Loans', 'loans', ['/loan-new', '/loan-sent', '/loan']],
  ['/money', 'Investments', 'chart', ['/money-new', '/money-item', '/money-edit']],
  ['/family', 'Family', 'family', ['/invite', '/release', '/access']],
  ['/partners', 'Partner access', 'briefcase', ['/partner-access']],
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
  const nav: Nav[] = NAV.map(([p, label, icon]) => [p, label, icon, p === '/partners' ? s.partners.filter(x => x.status === 'invited').length : 0])
  return (
    <Dash role="My vault" title={s.name ? `Namaste, ${s.name.split(' ')[0]}` : 'Namaste'} me={{ phone: s.phone ?? '', name: s.name ?? null, photo: s.photo ?? null }}
      unread={notes.filter(n => !read.includes(n.id)).length} nav={nav} tab={tab}
      onTab={t => go(t === 'notes' ? '/notes' : t === 'profile' ? '/account' : t)} onOut={async () => { await leave(); go('/signup') }}>
      {path === '/notes' ? <main><Notes notes={notes} read={read} mark={mark} /></main> : children}
    </Dash>
  )
}

function OwnerHome() {
  const { s } = useStore()
  const next = reminders(s).slice(0, 5)
  const open = s.loans.filter(l => l.status !== 'confirmed' && !l.repaid)
  const urgent = notesOf(s).filter(n => /^(alert|agree|partner):/.test(n.id))
  return (
    <main>
      <div className="pagehead"><h1>Overview</h1><span className="pair"><a className="btn small" href="#/add">Add a file</a><a className="btn ghost small" href="#/loan-new">Record a loan</a></span></div>
      {urgent.map(n => <button key={n.id} className={'banner' + (n.icon === 'alert' ? ' bad' : '')} onClick={n.go}><Icon n={n.icon} /><span><b>{n.title}.</b> {n.sub}.</span></button>)}
      <div className="kpis">
        <Kpi label="Files" value={s.items.length} sub={`${s.items.filter(i => i.sealed).length} sealed`} icon="vault" onClick={() => go('/vault')} />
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
          <div className="headrow"><h2>Newest files</h2><a href="#/vault">See all</a></div>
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

function OwnerAdd() {
  const { s } = useStore()
  const { err, start, note } = useStart()
  const [over, setOver] = useState(false)
  return (
    <main>
      <div className="pagehead"><h1>Add a file</h1></div>
      <p role="alert" className="err">{err}</p>
      <div className="addgrid">
        <label className={'dropzone' + (over ? ' over' : '')}
          onDragOver={e => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)}
          onDrop={e => { e.preventDefault(); setOver(false); start('file', '/details', e.dataTransfer.files[0]) }}>
          <span className="round"><Icon n="upload" size={30} /></span>
          <b>Drop a file here</b>
          <small>PDF or picture, up to 8 MB</small>
          <span className="btn">Choose a file</span>
          <input type="file" className="sr" accept="image/*,application/pdf" onChange={e => start('file', '/details', e.target.files?.[0])} />
        </label>
        <label className="way p-photo"><span className="round"><Icon n="camera" size={26} /></span><b>Take a photo</b><Icon n="next" />
          <input type="file" className="sr" accept="image/*" capture="environment" onChange={e => start('photo', '/photo', e.target.files?.[0])} />
        </label>
        <button className="way p-file" onClick={note}><span className="round"><Icon n="note" size={26} /></span><b>Write a note</b><Icon n="next" /></button>
      </div>
      {s.items.length > 0 && <>
        <div className="headrow"><h2>Added recently</h2><a href="#/vault">See all {s.items.length}</a></div>
        <div className="papergrid">{s.items.slice(0, 4).map(i => <a className="papercard" key={i.id} href={'#/item/' + i.id}><Tile kind={i.kind} sealed={i.sealed} /><b>{i.title}</b><small>{i.type}</small></a>)}</div>
      </>}
    </main>
  )
}

const DIRS = [['', 'All'], ['lent', 'You lent'], ['borrowed', 'You borrowed']]
function OwnerLoans() {
  const { s, up, refresh } = useStore()
  const [q, setQ] = useState('')
  useEffect(() => { refresh().catch(() => {}) }, []) // the other person may have answered since this was last loaded
  const dir = s.loanDir ?? '', status = s.loanStatus ?? ''
  const show = (loanDir: string, loanStatus: string) => { up({ loanDir, loanStatus }); setQ('') }
  const count = (st: string) => s.loans.filter(l => statusOf(l) === st).length
  const ofType = s.loans.filter(l => !dir || l.dir === dir)
  const shown = ofType.filter(l => (!status || statusOf(l) === status) && l.person.toLowerCase().includes(q.trim().toLowerCase()))
  return (
    <main>
      <div className="pagehead"><h1>Loan tracker</h1><a className="btn small" href="#/loan-new"><Icon n="plus" size={18} />Record a loan</a></div>
      <div className="kpis">
        <Kpi label="You have lent" value={rupee(owed(s, 'lent'))} sub="Not repaid yet" icon="loans" onClick={() => show('lent', '')} />
        <Kpi label="You owe" value={rupee(owed(s, 'borrowed'))} sub="Not repaid yet" icon="loans" onClick={() => show('borrowed', '')} />
        <Kpi label="Waiting" value={count('waiting')} sub="No answer yet" icon="clock" onClick={() => show('', 'waiting')} />
        <Kpi label="Disputed" value={count('disputed')} sub="To sort out" icon="alert" onClick={() => show('', 'disputed')} />
      </div>
      {s.loans.length === 0 ? <p className="empty">No loans yet. Record one and send the link to the other person.</p> : <>
        <div className="toolbar">
          <div className="seg" role="group" aria-label="Show lent or borrowed">
            {DIRS.map(([k, name]) => <button key={k} aria-pressed={dir === k} onClick={() => up({ loanDir: k })}>{name} <em>{s.loans.filter(l => !k || l.dir === k).length}</em></button>)}
          </div>
          <select aria-label="Show one status" value={status} onChange={e => up({ loanStatus: e.target.value })}>
            <option value="">Any status</option>
            {Object.entries(LOAN_STATUS).map(([k, name]) => <option key={k} value={k}>{name} ({ofType.filter(l => statusOf(l) === k).length})</option>)}
          </select>
          <label className="search"><Icon n="search" size={18} /><input type="search" placeholder="Search by name" aria-label="Search loans by name" value={q} onChange={e => setQ(e.target.value)} /></label>
        </div>
        {shown.length === 0 ? <div className="empty"><p>No loans match.</p><button className="textlink" onClick={() => show('', '')}>Show all loans</button></div> : (
          <div className="tablewrap">
            <table className="loanlist">
              <thead><tr><th>Person</th><th>Type</th><th>Date</th><th>Repayment date</th><th>Status</th><th>Amount</th></tr></thead>
              <tbody>{shown.map(l => (
                <tr key={l.id} className="go" onClick={() => go('/loan/' + l.id)}>
                  <td><span className="initials">{initials(l.person)}</span><a href={'#/loan/' + l.id} onClick={e => e.stopPropagation()}>{l.person}</a><small className="onphone">{l.dir === 'lent' ? 'You lent' : 'You borrowed'}, {fmt(l.date)}</small></td>
                  <td><span className={'way-' + l.dir}>{l.dir === 'lent' ? 'You lent' : 'You borrowed'}</span></td>
                  <td>{fmt(l.date)}</td>
                  <td>{l.repaid ? <small>Repaid on {fmt(l.repaid)}</small> : l.reminder ? fmt(l.reminder) : <small>Not set</small>}</td>
                  <td>{l.repaid ? <span className="pill confirmed">Repaid</span> : <Status v={l.status} />}</td>
                  <td>{rupee(l.amount)}</td>
                </tr>))}</tbody>
            </table>
          </div>
        )}
      </>}
    </main>
  )
}

function OwnerShared() {
  const { s, refresh } = useStore()
  useEffect(() => { refresh().catch(() => {}) }, [])
  return (
    <main>
      <div className="pagehead"><h1>Shared with me</h1></div>
      {s.family.length === 0 && <p className="empty">Nobody has added you to their family yet. When they do, what they share with you will show up here.</p>}
      {s.family.map(f => {
        const c = f.claim
        const now = f.items.filter(i => i.who === 'now')
        return (
          <section key={f.memberId} className="panel person" aria-label={f.ownerName}>
            <header>
              <span className="initials">{initials(f.ownerName)}</span>
              <span className="grow"><h2>{f.ownerName}</h2><small>You are their {f.relation.toLowerCase()}</small></span>
              {f.trusted && <span className="pill confirmed"><Icon n="check" size={14} />Trusted person</span>}
              <span className="pill info">{now.length} {now.length === 1 ? 'file' : 'files'}</span>
            </header>
            {c?.paused && <Paused />}
            {mustAgree(f) && <Agree f={f} />}
            {c && isOpen(f) && <a className="banner" href={(c.stage === 'waiting' ? '#/f/waiting/' : '#/f/claim/') + f.memberId}><Icon n="clock" /><span><b>{c.mine ? 'Your claim is in progress.' : 'A claim is in progress.'}</b> See where it is.</span></a>}
            {c?.stage === 'cancelled' && <a className="banner" href={'#/f/claim/' + f.memberId}><Icon n="check" /><span><b>The claim was cancelled.</b> {f.ownerName} told Vault they are alive.</span></a>}
            {c?.stage === 'released' && <a className="banner" href={'#/f/released/' + f.memberId}><Icon n="eye" /><span><b>Items have been released to you.</b> Open them.</span></a>}
            {now.length === 0 ? <p className="hint">Nothing is shared with you yet.</p> : (
              <div className="papergrid">{now.map(i => <a className="papercard" key={i.id} href={'#/f/item/' + i.id}><Tile kind={i.kind} sealed={i.sealed} /><b>{i.title}</b><small>{i.type}</small></a>)}</div>
            )}
            {f.claim?.stage !== 'released' && !isOpen(f) && <a className="banner" href="#/money"><Icon n="chart" /><span><b>Share your investments.</b> Let {f.ownerName} see your gold, mutual funds and more.</span></a>}
            {!isOpen(f) && c?.stage !== 'released' && <a className="textlink quiet" href={'#/f/report/' + f.memberId}>Report the death of {f.ownerName}</a>}
          </section>
        )
      })}
    </main>
  )
}

export const WEB_PAGES: Record<string, () => ReactNode> = { '/home': () => <OwnerHome />, '/add': () => <OwnerAdd />, '/loans': () => <OwnerLoans />, '/f/home': () => <OwnerShared /> }
