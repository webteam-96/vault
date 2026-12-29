import { useEffect, useState, type ReactNode } from 'react'
import { AnimatePresence, motion, MotionConfig } from 'motion/react'
import { useStore } from './store'
import { Icon, Screen, Seal } from './ui'
import { DEMO, restoreSession } from './api'
import * as O from './owner'
import * as L from './loans'
import * as M from './money'
import * as B from './bankloans'
import * as P from './partners'
import * as F from './family'
import * as W from './web'
import { OwnerDash, WEB_PAGES } from './webowner'

type Role = 'Owner' | 'Borrower' | 'Family member' | 'Vault reviewer' | 'Partner'
type Route = { n?: number; path: string; title: string; role: Role; el: (param: string) => ReactNode; nav?: string }

// Numbers match the screen list in the prototype flow document.
const ROUTES: Route[] = [
  { n: 1, path: '/welcome', title: 'Welcome', role: 'Owner', el: () => <O.Welcome /> },
  { n: 2, path: '/signup', title: 'Sign up', role: 'Owner', el: () => <O.SignUp /> },
  { n: 3, path: '/secure', title: 'Set password and recovery key', role: 'Owner', el: () => <O.Secure /> },
  { path: '/unlock', title: 'Unlock your vault', role: 'Owner', el: () => <O.Unlock /> },
  { path: '/password', title: 'Change password', role: 'Owner', el: () => <O.Password /> },
  { path: '/account', title: 'Your account', role: 'Owner', el: () => <O.Account /> },
  { path: '/profile', title: 'Your details', role: 'Owner', el: () => <O.Profile /> },
  { path: '/partners', title: 'Partner access', role: 'Owner', el: () => <P.Partners /> },
  { path: '/partner-access', title: 'Give access', role: 'Owner', el: id => <P.PartnerAccess key={id} id={id} /> },
  { path: '/delete-account', title: 'Delete account', role: 'Owner', el: () => <O.DeleteAccount /> },
  { n: 4, path: '/home', title: 'Home', role: 'Owner', el: () => <O.Home /> },
  { path: '/notes', title: 'Notifications', role: 'Owner', el: () => null }, // web application only: OwnerDash draws it
  { n: 5, path: '/vault', title: 'My vault', role: 'Owner', el: () => <O.Vault /> },
  { n: 6, path: '/item', nav: '/item/i1', title: 'Item detail', role: 'Owner', el: id => <O.ItemDetail id={id} /> },
  { n: 7, path: '/add', title: 'Add a file', role: 'Owner', el: () => <O.Add /> },
  { n: 8, path: '/photo', title: 'Take a photo', role: 'Owner', el: () => <O.Photo /> },
  { n: 9, path: '/details', title: 'Check the details', role: 'Owner', el: () => <O.Details /> },
  { n: 10, path: '/who', title: 'Who sees it', role: 'Owner', el: () => <O.WhoSees /> },
  { n: 11, path: '/seal', title: 'Seal it or keep it smart', role: 'Owner', el: () => <O.SealChoice /> },
  { n: 12, path: '/saved', title: 'Item saved', role: 'Owner', el: () => <O.Saved /> },
  { n: 13, path: '/family', title: 'Family members', role: 'Owner', el: () => <F.Family /> },
  { path: '/access', title: 'Give access', role: 'Owner', el: id => <F.Access key={id} id={id} /> },
  { n: 14, path: '/invite', title: 'Invite a family member', role: 'Owner', el: () => <F.Invite /> },
  { n: 15, path: '/release', title: 'Release settings', role: 'Owner', el: () => <F.Release /> },
  { n: 16, path: '/loans', title: 'Loan tracker', role: 'Owner', el: () => <L.Loans /> },
  { path: '/bank-loans', title: 'Institutional loans', role: 'Owner', el: () => <B.BankLoans /> },
  { path: '/bank-loan', title: 'Institutional loan', role: 'Owner', el: id => <B.BankLoan key={id} id={id} /> },
  { path: '/bank-loan-new', title: 'Add a loan', role: 'Owner', el: () => <B.BankLoanForm /> },
  { path: '/bank-loan-edit', title: 'Edit loan', role: 'Owner', el: id => <B.BankLoanForm key={id} id={id} /> },
  { n: 17, path: '/loan-new', title: 'Record a loan', role: 'Owner', el: () => <L.LoanNew /> },
  { n: 18, path: '/loan-sent', title: 'Loan sent for confirmation', role: 'Owner', el: () => <L.LoanSent /> },
  { n: 19, path: '/loan', nav: '/loan/l1', title: 'Loan detail', role: 'Owner', el: id => <L.LoanDetail id={id} /> },
  { path: '/money-item', title: 'Investment', role: 'Owner', el: id => <M.MoneyItem id={id} /> },
  { path: '/money-edit', title: 'Edit investment', role: 'Owner', el: id => <M.MoneyForm key={id} id={id} /> },
  { path: '/money-new', title: 'Add an investment', role: 'Owner', el: () => <M.MoneyForm /> },
  { path: '/money', title: 'Investments', role: 'Owner', el: () => <M.Money /> },
  { n: 20, path: '/reminders', title: 'Reminders', role: 'Owner', el: () => <O.Reminders /> },
  { n: 28, path: '/alert', title: 'Death reported alert', role: 'Owner', el: () => <F.Alert /> },
  { n: 29, path: '/cancelled', title: 'Claim cancelled', role: 'Owner', el: () => <F.Cancelled /> },
  { n: 21, path: '/b/message', title: 'Loan message with link', role: 'Borrower', el: () => <L.BMessage /> },
  { n: 22, path: '/b/confirm', title: 'Confirm the loan', role: 'Borrower', el: link => <L.BConfirm link={link} /> },
  { path: '/b/dispute', title: 'Dispute form', role: 'Borrower', el: link => <L.BDispute link={link} /> },
  { n: 23, path: '/b/confirmed', title: 'Loan confirmed', role: 'Borrower', el: link => <L.BConfirmed link={link} /> },
  { n: 24, path: '/f/home', title: 'Shared with you', role: 'Family member', el: () => <F.FHome /> },
  { n: 25, path: '/f/report', title: 'Report a death', role: 'Family member', el: id => <F.FReport id={id} /> },
  { n: 26, path: '/f/certificate', title: 'Upload the death certificate', role: 'Family member', el: () => <F.FCert /> },
  { n: 27, path: '/f/claim', title: 'Claim received', role: 'Family member', el: id => <F.FClaim id={id} /> },
  { n: 31, path: '/f/waiting', title: 'Waiting period', role: 'Family member', el: id => <F.FWaiting id={id} /> },
  { n: 32, path: '/f/released', title: 'Items released', role: 'Family member', el: id => <F.FReleased id={id} /> },
  { path: '/f/item', title: 'Shared item', role: 'Family member', el: id => <O.ItemDetail id={id} readOnly /> },
  { n: 30, path: '/review', title: 'Claim review', role: 'Vault reviewer', el: () => <W.Review /> },
  { n: 33, path: '/partner', title: 'Partner dashboard', role: 'Partner', el: () => <W.Partner /> },
]
// Two separate apps share this shell: the mobile app (index.html) and the web application (web.html).
const APPS = {
  mobile: { roles: ['Owner', 'Borrower', 'Family member'] as Role[], home: '/welcome', name: 'mobile app', other: 'web.html', otherName: 'Open the web application' },
  web: { roles: ['Owner', 'Family member', 'Vault reviewer', 'Partner'] as Role[], home: '/signup', name: 'web application', other: './', otherName: 'Open the mobile app' },
}

const ONLY: Record<string, keyof typeof APPS> = { '/welcome': 'mobile', '/notes': 'web' }
const OPEN = ['/welcome', '/signup', '/secure', '/unlock'] // owner screens that work before sign-in

export function App({ app }: { app: keyof typeof APPS }) {
  const A = APPS[app]
  const read = () => location.hash.slice(1) || A.home
  const [h, setH] = useState(read)
  const [open, setOpen] = useState(false)
  const [boot, setBoot] = useState(true)
  const { signedIn, refresh } = useStore()
  // An owner stays signed in, in both apps. Staff sign in each time.
  useEffect(() => { restoreSession().then(ok => (ok ? refresh() : undefined)).catch(() => {}).finally(() => setBoot(false)) }, [])
  useEffect(() => {
    const f = () => { setH(read()); setOpen(false) }
    addEventListener('hashchange', f)
    return () => removeEventListener('hashchange', f)
  }, [])
  const mine = ROUTES.filter(x => A.roles.includes(x.role) && (ONLY[x.path] ?? app) === app)
  const r = mine.find(x => h === x.path || h.startsWith(x.path + '/')) ?? mine.find(x => x.path === A.home)!
  const param = h.slice(r.path.length + 1)
  const web = app === 'web'
  const owner = r.role === 'Owner' || r.role === 'Family member'
  const entry = OPEN.includes(r.path)
  useEffect(() => { if (web && owner) W.forgetStaff() }, [r])
  // In the web application the sign-in page is the first page, so someone already signed in goes on to their vault.
  useEffect(() => { if (web && signedIn && !boot && r.path === '/signup') location.hash = '/home' }, [r, signedIn, boot])
  // The list of every screen is a building aid, not part of the product. Add ?screens to the address to see it.
  const screens = new URLSearchParams(location.search).has('screens')
  useEffect(() => { document.title = `${r.title} | Vault ${A.name}` }, [r])

  const view = (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div key={h} className="view" initial={{ opacity: 0, x: 14 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, transition: { duration: 0.1 } }} transition={{ duration: 0.22, ease: 'easeOut' }}>
        {boot ? <Screen title="Vault"><p className="empty">Opening your vault…</p></Screen>
          : owner && !entry && !signedIn
            ? <Screen title="Sign in first" foot={<a className="btn" href="#/signup">Sign in or sign up</a>}><p>Sign in with your mobile number to see {r.title.toLowerCase()}.</p></Screen>
            : web && WEB_PAGES[r.path] ? WEB_PAGES[r.path]() : r.el(param)}
      </motion.div>
    </AnimatePresence>
  )
  // The menu and header stay still while the page inside them changes.
  const page = !web || !owner ? view
    : boot || entry || !signedIn ? <W.Shell><W.SignInFrame kind="owner">{view}</W.SignInFrame></W.Shell>
    : <OwnerDash path={r.path}>{view}</OwnerDash>
  return (
    <MotionConfig reducedMotion="user">
      <div className={screens ? 'stage' : 'stage bare'}>
        {screens && <><button className="strip" onClick={() => setOpen(true)} aria-expanded={open}><Icon n="list" size={18} />{r.n ? `${r.n}. ` : ''}{r.title}<span>All screens</span></button>
        <nav className={'nav' + (open ? ' open' : '')} aria-label="Prototype screens">
          <div className="brand"><Seal size={28} /><b>Vault</b><span>{A.name}</span>
            <button className="close" onClick={() => setOpen(false)} aria-label="Close screen list"><Icon n="x" /></button>
          </div>
          <p className="navnote">{DEMO ? 'This is a demo. The data is made up and is kept only in this browser.' : 'Everything here is real and saved on the server.'}</p>
          {import.meta.env.VITE_DEMO === '1' && <a className="navnote resetdemo" href="?reset">Reset the demo data</a>}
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
          <a className="navnote other" href={A.other + '?screens'}>{A.otherName}</a>
        </nav></>}
        <div className="floor">
          {web ? <div className="desk">{page}</div> : (
            <div className="phone">
              {r.role === 'Borrower' && r.path !== '/b/message' && <div className="urlbar"><Icon n="lock" size={14} />{location.host}</div>}
              <div className="views">{view}</div>
            </div>
          )}
        </div>
      </div>
    </MotionConfig>
  )
}
