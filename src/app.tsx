import { useEffect, useState, type ReactNode } from 'react'
import { AnimatePresence, motion, MotionConfig } from 'motion/react'
import { useStore } from './store'
import { Icon, Screen, Seal } from './ui'
import { restoreSession } from './api'
import * as O from './owner'
import * as L from './loans'
import * as F from './family'
import * as W from './web'

type Role = 'Owner' | 'Borrower' | 'Family member' | 'Vault reviewer' | 'Partner'
type Route = { n?: number; path: string; title: string; role: Role; el: (param: string) => ReactNode; nav?: string }

// Numbers match the screen list in the prototype flow document.
const ROUTES: Route[] = [
  { n: 1, path: '/welcome', title: 'Welcome', role: 'Owner', el: () => <O.Welcome /> },
  { n: 2, path: '/signup', title: 'Sign up', role: 'Owner', el: () => <O.SignUp /> },
  { n: 3, path: '/secure', title: 'Set password and recovery key', role: 'Owner', el: () => <O.Secure /> },
  { path: '/unlock', title: 'Unlock your vault', role: 'Owner', el: () => <O.Unlock /> },
  { path: '/password', title: 'Change password', role: 'Owner', el: () => <O.Password /> },
  { n: 4, path: '/home', title: 'Home', role: 'Owner', el: () => <O.Home /> },
  { n: 5, path: '/vault', title: 'My vault', role: 'Owner', el: () => <O.Vault /> },
  { n: 6, path: '/item', nav: '/item/i1', title: 'Item detail', role: 'Owner', el: id => <O.ItemDetail id={id} /> },
  { n: 7, path: '/add', title: 'Add an item', role: 'Owner', el: () => <O.Add /> },
  { n: 8, path: '/photo', title: 'Take a photo', role: 'Owner', el: () => <O.Photo /> },
  { n: 9, path: '/details', title: 'Check the details', role: 'Owner', el: () => <O.Details /> },
  { n: 10, path: '/who', title: 'Who sees it', role: 'Owner', el: () => <O.WhoSees /> },
  { n: 11, path: '/seal', title: 'Seal it or keep it smart', role: 'Owner', el: () => <O.SealChoice /> },
  { n: 12, path: '/saved', title: 'Item saved', role: 'Owner', el: () => <O.Saved /> },
  { n: 13, path: '/family', title: 'Family members', role: 'Owner', el: () => <F.Family /> },
  { n: 14, path: '/invite', title: 'Invite a family member', role: 'Owner', el: () => <F.Invite /> },
  { n: 15, path: '/release', title: 'Release settings', role: 'Owner', el: () => <F.Release /> },
  { n: 16, path: '/loans', title: 'Loan tracker', role: 'Owner', el: () => <L.Loans /> },
  { n: 17, path: '/loan-new', title: 'Record a loan', role: 'Owner', el: () => <L.LoanNew /> },
  { n: 18, path: '/loan-sent', title: 'Loan sent for confirmation', role: 'Owner', el: () => <L.LoanSent /> },
  { n: 19, path: '/loan', nav: '/loan/l1', title: 'Loan detail', role: 'Owner', el: id => <L.LoanDetail id={id} /> },
  { n: 20, path: '/reminders', title: 'Reminders', role: 'Owner', el: () => <O.Reminders /> },
  { n: 28, path: '/alert', title: 'Death reported alert', role: 'Owner', el: () => <F.Alert /> },
  { n: 29, path: '/cancelled', title: 'Claim cancelled', role: 'Owner', el: () => <F.Cancelled /> },
  { n: 21, path: '/b/message', title: 'Loan message with link', role: 'Borrower', el: () => <L.BMessage /> },
  { n: 22, path: '/b/confirm', title: 'Confirm the loan', role: 'Borrower', el: () => <L.BConfirm /> },
  { path: '/b/dispute', title: 'Dispute form', role: 'Borrower', el: () => <L.BDispute /> },
  { n: 23, path: '/b/confirmed', title: 'Loan confirmed', role: 'Borrower', el: () => <L.BConfirmed /> },
  { n: 24, path: '/f/home', title: 'Family home', role: 'Family member', el: () => <F.FHome /> },
  { n: 25, path: '/f/report', title: 'Report a death', role: 'Family member', el: () => <F.FReport /> },
  { n: 26, path: '/f/certificate', title: 'Upload the death certificate', role: 'Family member', el: () => <F.FCert /> },
  { n: 27, path: '/f/claim', title: 'Claim received', role: 'Family member', el: () => <F.FClaim /> },
  { n: 31, path: '/f/waiting', title: 'Waiting period', role: 'Family member', el: () => <F.FWaiting /> },
  { n: 32, path: '/f/released', title: 'Items released', role: 'Family member', el: () => <F.FReleased /> },
  { path: '/f/item', title: 'Released item', role: 'Family member', el: id => <O.ItemDetail id={id} readOnly /> },
  { n: 30, path: '/review', title: 'Claim review', role: 'Vault reviewer', el: () => <W.Review /> },
  { n: 33, path: '/partner', title: 'Partner dashboard', role: 'Partner', el: () => <W.Partner /> },
]
// Two separate apps share this shell: the mobile app (index.html) and the web application (web.html).
const APPS = {
  mobile: { roles: ['Owner', 'Borrower', 'Family member'] as Role[], home: '/welcome', name: 'mobile app', other: 'web.html', otherName: 'Open the web application' },
  web: { roles: ['Vault reviewer', 'Partner'] as Role[], home: '/review', name: 'web application', other: './', otherName: 'Open the mobile app' },
}

const OPEN = ['/welcome', '/signup', '/secure', '/unlock'] // owner screens that work before sign-in

function Controls() {
  const { s, up, reset } = useStore()
  const c = s.claim
  const set = (p: Partial<typeof c>) => up({ claim: { ...c, ...p } })
  return (
    <div className="controls">
      <h2>Prototype controls</h2>
      <p>Claim: {c.stage}{c.paused ? ', paused' : ''}</p>
      <button disabled={c.stage !== 'none' && c.stage !== 'raised'} onClick={() => set({ stage: 'review' })}>Owner does not respond</button>
      <button disabled={c.stage !== 'review' || c.agreed >= 2} onClick={() => set({ agreed: c.agreed + 1 })}>A trusted person agrees ({c.agreed} of 2)</button>
      <button disabled={c.stage !== 'waiting' || c.paused} onClick={() => set({ stage: 'released' })}>Jump to the release date</button>
      <button onClick={() => set({ paused: !c.paused })}>{c.paused ? 'Lift the pause' : 'Pause release (family dispute)'}</button>
      <button onClick={reset}>Reset demo data</button>
    </div>
  )
}

export function App({ app }: { app: keyof typeof APPS }) {
  const A = APPS[app]
  const read = () => location.hash.slice(1) || A.home
  const [h, setH] = useState(read)
  const [open, setOpen] = useState(false)
  const [boot, setBoot] = useState(true)
  const { s, signedIn, refresh } = useStore()
  useEffect(() => { restoreSession().then(ok => (ok ? refresh() : undefined)).catch(() => {}).finally(() => setBoot(false)) }, [])
  useEffect(() => {
    const f = () => { setH(read()); setOpen(false) }
    addEventListener('hashchange', f)
    return () => removeEventListener('hashchange', f)
  }, [])
  const mine = ROUTES.filter(x => A.roles.includes(x.role))
  const r = mine.find(x => h === x.path || h.startsWith(x.path + '/')) ?? mine.find(x => x.path === A.home)!
  const param = h.slice(r.path.length + 1)
  const web = app === 'web'
  useEffect(() => { document.title = `${r.title} | Vault ${A.name}` }, [r])

  const view = (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div key={h} className="view" initial={{ opacity: 0, x: 14 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, transition: { duration: 0.1 } }} transition={{ duration: 0.22, ease: 'easeOut' }}>
        {boot ? <Screen title="Vault"><p className="empty">Opening your vault…</p></Screen>
          : r.role === 'Owner' && !OPEN.includes(r.path) && !signedIn
            ? <Screen title="Sign in first" foot={<a className="btn" href="#/signup">Sign in or sign up</a>}><p>Your vault opens only for you. Sign in with your mobile number to see {r.title.toLowerCase()}.</p></Screen>
            // These screens show the latest loan; a new owner has none yet.
            : s.loans.length === 0 && (r.path === '/loan-sent' || r.path.startsWith('/b/'))
              ? <Screen title="No loan yet" foot={<a className="btn" href="#/loan-new">Record a loan</a>}><p>This screen shows the latest loan. Record one first.</p></Screen>
              : r.el(param)}
      </motion.div>
    </AnimatePresence>
  )
  return (
    <MotionConfig reducedMotion="user">
      <div className="stage">
        <button className="strip" onClick={() => setOpen(true)} aria-expanded={open}><Icon n="list" size={18} />{r.n ? `${r.n}. ` : ''}{r.title}<span>All screens</span></button>
        <nav className={'nav' + (open ? ' open' : '')} aria-label="Prototype screens">
          <div className="brand"><Seal size={28} /><b>Vault</b><span>{A.name}</span>
            <button className="close" onClick={() => setOpen(false)} aria-label="Close screen list"><Icon n="x" /></button>
          </div>
          <p className="navnote">The owner's vault and family list are real and saved. Loans, claims, the reviewer and the partner screens still run on demo data.</p>
          {A.roles.map(role => (
            <section key={role}>
              <h2>{role}</h2>
              <ol>
                {ROUTES.filter(x => x.role === role && x.n).map(x => (
                  <li key={x.path}><a href={'#' + (x.nav ?? x.path)} aria-current={x === r ? 'page' : undefined}><i>{x.n}</i>{x.title}</a></li>
                ))}
              </ol>
            </section>
          ))}
          <Controls />
          <a className="navnote other" href={A.other}>{A.otherName}</a>
        </nav>
        <div className="floor">
          {web ? <div className="desk">{view}</div> : (
            <div className="phone">
              {r.role === 'Borrower' && r.path !== '/b/message' && <div className="urlbar"><Icon n="lock" size={14} />vault.example/l/7Kq2</div>}
              <div className="views">{view}</div>
            </div>
          )}
        </div>
      </div>
    </MotionConfig>
  )
}
