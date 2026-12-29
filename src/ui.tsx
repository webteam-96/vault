import { useEffect, useRef, useState, type ReactNode } from 'react'
import { animate, motion } from 'motion/react'
import { OtpVerification, type OtpVerificationProps, type VerifyResult } from './otp/OtpVerification'
import { Menu } from './menu'
import { rupee } from './store'

// One hand-drawn icon set: 24 grid, 1.75 stroke, round joins.
const P: Record<string, string> = {
  back: 'M15 5l-7 7 7 7',
  next: 'M9 5l7 7-7 7',
  home: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z',
  vault: 'M4 4h16v16H4z M8.5 12a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0-7 0 M12 8.5V7 M7 20v1.5 M17 20v1.5',
  loans: 'M7 5h10 M7 9h10 M7 5c6 0 6 8 0 8l7 7',
  family: 'M9 11a3 3 0 1 0 0-6a3 3 0 0 0 0 6 M3 20c0-4 3-6 6-6s6 2 6 6 M17 11a2.5 2.5 0 1 0 0-5 M16 14c3 0 5 2 5 6',
  plus: 'M12 5v14 M5 12h14',
  chart: 'M4 4v16h16 M8 16v-4 M12 16V8 M16 16v-6 M20 16V5',
  bell: 'M6 17v-6a6 6 0 0 1 12 0v6l2 2H4z M10 21h4',
  shield: 'M12 3l7 3v6c0 4.5-3 7.5-7 9c-4-1.5-7-4.5-7-9V6z M9 12l2 2l4-4',
  bank: 'M4 10l8-6l8 6z M6 10v8 M10 10v8 M14 10v8 M18 10v8 M3 20h18',
  car: 'M4 17v-5l2-6h12l2 6v5z M4 12h16 M7 17v2 M17 17v2 M7.5 14.5h.5 M16 14.5h.5',
  briefcase: 'M4 8h16v11H4z M9 8V5h6v3 M4 13h16',
  camera: 'M4 8h4l2-3h4l2 3h4v11H4z M12 17a3.5 3.5 0 1 0 0-7a3.5 3.5 0 0 0 0 7',
  file: 'M6 3h8l4 4v14H6z M14 3v4h4',
  note: 'M5 4h14v16H5z M8 9h8 M8 13h8 M8 17h5',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  lock: 'M6 11h12v9H6z M8.5 11V8a3.5 3.5 0 0 1 7 0v3',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z M12 15a3 3 0 1 0 0-6a3 3 0 0 0 0 6',
  clock: 'M12 21a9 9 0 1 0 0-18a9 9 0 0 0 0 18 M12 7v5l3 2',
  alert: 'M12 3l10 18H2z M12 10v5 M12 18v.5',
  upload: 'M12 16V4 M7 9l5-5 5 5 M4 20h16',
  x: 'M6 6l12 12 M18 6L6 18',
  menu: 'M4 7h16 M4 12h16 M4 17h16',
  gear: 'M4 8h9 M17 8h3 M4 16h3 M11 16h9 M13 8a2 2 0 1 0 4 0a2 2 0 1 0-4 0 M7 16a2 2 0 1 0 4 0a2 2 0 1 0-4 0',
  moon: 'M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z',
  list: 'M4 6h16 M4 12h16 M4 18h16',
  user: 'M12 12a4 4 0 1 0 0-8a4 4 0 0 0 0 8 M4 21c0-4.5 3.5-7 8-7s8 2.5 8 7',
  search: 'M11 18a7 7 0 1 0 0-14a7 7 0 0 0 0 14 M16 16l5 5',
  signout: 'M14 4h5v16h-5 M4 12h11 M11 8l4 4-4 4',
  trash: 'M5 7h14 M9 7V4h6v3 M7 7l1 13h8l1-13 M10 11v5 M14 11v5',
}
export const Icon = ({ n, size = 22 }: { n: string; size?: number }) => (
  <svg className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={P[n]} />
  </svg>
)

// The seal: a lac-red scalloped stamp. It appears only on sealed things.
const scallop = (() => {
  const n = 14, r = 42, R = 52
  let d = ''
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2, b = ((i - 0.5) / n) * Math.PI * 2
    const pt = `${(r * Math.cos(a)).toFixed(1)} ${(r * Math.sin(a)).toFixed(1)}`
    d += i ? `Q${(R * Math.cos(b)).toFixed(1)} ${(R * Math.sin(b)).toFixed(1)} ${pt}` : `M${pt}`
  }
  return d + 'Z'
})()
export const SealShape = () => (
  <g>
    <path d={scallop} fill="var(--lac)" />
    <circle r="31" fill="none" stroke="#fff" strokeOpacity=".3" strokeWidth="1.5" />
    <path d="M-13 -12L0 14L13 -12" fill="none" stroke="#fff" strokeOpacity=".92" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
  </g>
)
export const Seal = ({ size = 24 }: { size?: number }) => (
  <svg className="seal" width={size} height={size} viewBox="-50 -50 100 100" aria-hidden="true"><SealShape /></svg>
)

export const Doc = ({ sealed, big, kind = 'file' }: { sealed?: boolean; big?: boolean; kind?: 'photo' | 'file' | 'note' }) => (
  <span className={'doc is-' + kind + (big ? ' big' : '')} aria-hidden="true">
    <i /><i /><i />
    {sealed && <Seal size={big ? 60 : 22} />}
  </span>
)

/** A tinted square with the icon for the kind of item; the lac seal sits on its corner when the item is sealed. */
export const Tile = ({ kind, sealed }: { kind: 'photo' | 'file' | 'note'; sealed?: boolean }) => (
  <span className={'tile t-' + kind} aria-hidden="true">
    <Icon n={kind === 'photo' ? 'camera' : kind} />
    {sealed && <Seal size={20} />}
  </span>
)

export const Status = ({ v }: { v: 'waiting' | 'confirmed' | 'disputed' }) => (
  <span className={'pill ' + v}>
    <Icon n={v === 'confirmed' ? 'check' : v === 'waiting' ? 'clock' : 'alert'} size={14} />
    {v[0].toUpperCase() + v.slice(1)}
  </span>
)

const TABS = [['/home', 'home', 'Home'], ['/vault', 'vault', 'Vault'], ['/add', 'plus', 'Add a file'], ['/loans', 'loans', 'Loans'], ['/family', 'family', 'Family']]
function TabBar() {
  const here = location.hash.slice(1)
  return (
    <nav className="tabbar" aria-label="Main">
      {TABS.map(([path, icon, label]) => (
        <a key={path} href={'#' + path} className={path === '/add' ? 'add' : ''} aria-current={here === path || (path === '/loans' && here === '/bank-loans') ? 'page' : undefined} aria-label={path === '/add' ? label : undefined}>
          <Icon n={icon} />{path !== '/add' && <span>{label}</span>}
        </a>
      ))}
    </nav>
  )
}

export function Screen({ title, back, children, foot, tabs, tone }: {
  title?: string; back?: string | (() => void); children: ReactNode; foot?: ReactNode; tabs?: boolean; tone?: string
}) {
  return (
    <div className={'screen ' + (tone ?? '')}>
      {(title || back) && (
        <header className="bar">
          {typeof back === 'string' ? <a className="iconbtn" href={'#' + back} aria-label="Back"><Icon n="back" /></a> : back && <button className="iconbtn" onClick={back} aria-label="Back"><Icon n="back" /></button>}
          {title && <h1>{title}</h1>}
          {tabs && title && <Menu />}
        </header>
      )}
      <main className="body">{children}</main>
      {foot && <footer className="foot">{foot}</footer>}
      {tabs && <TabBar />}
    </div>
  )
}

export const buzz = (p: number | number[]) => { try { navigator.vibrate?.(p) } catch { /* no haptics on this device */ } }

// The code card (src/otp) speaks in results; the server speaks in errors. A `triesLeft` number means a wrong or used-up code,
// anything else means the request itself failed.
export function Otp({ to, verify, onResend, onDone, hint, copy, celebrate }: {
  to: string; verify: (code: string) => Promise<void>; onResend: () => Promise<void>; onDone: () => void; hint?: ReactNode
} & Pick<OtpVerificationProps, 'copy' | 'celebrate'>) {
  const check = async (code: string): Promise<VerifyResult> => {
    try { await verify(code); return { ok: true } } catch (e) {
      const left = (e as { triesLeft?: number }).triesLeft
      if (left === undefined) throw e
      buzz([30, 40, 30])
      const message = (e as Error).message
      return { ok: false, attemptsLeft: left, message: message.includes('expired') ? message : undefined }
    }
  }
  return (
    <div className="otp">
      <OtpVerification onVerify={check} onResend={onResend} onContinue={onDone} celebrate={celebrate} copy={{ subtitle: `Enter the 6-digit code sent to ${to}.`, ...copy }} />
      {hint && <p className="hint">{hint}</p>}
    </div>
  )
}

// Press and hold, so a life-or-death action cannot fire by accident.
export function Hold({ children, onDone }: { children: ReactNode; onDone: () => void }) {
  const [on, setOn] = useState(false)
  const t = useRef<number | undefined>(undefined)
  const stop = () => { setOn(false); clearTimeout(t.current); t.current = undefined }
  const start = () => {
    if (t.current) return
    setOn(true)
    t.current = window.setTimeout(() => { buzz(40); onDone() }, 1500)
  }
  useEffect(() => () => clearTimeout(t.current), [])
  return (
    <button type="button" className={'btn hold' + (on ? ' on' : '')} onPointerDown={start} onPointerUp={stop} onPointerLeave={stop}
      onKeyDown={e => { if (e.key === ' ' || e.key === 'Enter') start() }} onKeyUp={stop} onContextMenu={e => e.preventDefault()}>
      <span>{children}</span>
    </button>
  )
}

let counted = false
export function Count({ to }: { to: number }) {
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (counted || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const c = animate(0, to, { duration: 0.8, ease: 'easeOut', onUpdate: v => { if (ref.current) ref.current.textContent = rupee(Math.round(v)) } })
    return () => { c.stop(); counted = true }
  }, [to])
  return <span ref={ref}>{rupee(to)}</span>
}

// The signature moment: a paper folds into an envelope and the seal presses down.
export function SealAnim({ sealed }: { sealed: boolean }) {
  useEffect(() => {
    if (!sealed) return
    const t = setTimeout(() => buzz(35), 600)
    return () => clearTimeout(t)
  }, [sealed])
  const line = 'var(--steel-300)'
  const paper = (
    <>
      <rect x="62" y="22" width="76" height="100" fill="#fff" stroke={line} />
      {[40, 54, 68, 82, 96].map((y, i) => (
        <motion.rect key={y} x="72" y={y} width={i === 4 ? 30 : 56} height="4" rx="2" fill={line}
          animate={sealed ? {} : { fill: ['#c5cce0', '#1b6b42', '#c5cce0'] }} transition={{ delay: 0.25 + i * 0.12, duration: 0.5 }} />
      ))}
    </>
  )
  return (
    <svg className="sealanim" viewBox="0 0 200 150" aria-hidden="true">
      {!sealed ? paper : (
        <>
          <motion.g initial={{ y: 0, scale: 1, opacity: 1 }} animate={{ y: 14, scale: 0.8, opacity: 0 }} transition={{ duration: 0.35, ease: 'easeIn' }}>{paper}</motion.g>
          <motion.g initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.2, duration: 0.2 }}>
            <rect x="32" y="38" width="136" height="92" rx="3" fill="#fff" stroke={line} />
            <path d="M32 130L100 84L168 130" fill="none" stroke={line} />
          </motion.g>
          <motion.path d="M32 38L100 92L168 38Z" fill="#f1f5f3" stroke={line} strokeLinejoin="round"
            initial={{ scaleY: -1 }} animate={{ scaleY: 1 }} transition={{ delay: 0.3, duration: 0.25, ease: 'easeOut' }} style={{ originY: 0 }} />
          <g transform="translate(100 90) scale(.5)">
            <motion.g initial={{ scale: 2.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ delay: 0.6, type: 'spring', stiffness: 520, damping: 24 }}>
              <SealShape />
            </motion.g>
          </g>
        </>
      )}
    </svg>
  )
}

export const Tick = () => (
  <svg className="tick" viewBox="0 0 64 64" aria-hidden="true">
    <circle cx="32" cy="32" r="30" fill="none" stroke="var(--ok)" strokeWidth="2.5" />
    <motion.path d="M19 33l9 9 17-19" fill="none" stroke="var(--ok)" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round"
      initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ delay: 0.15, duration: 0.45, ease: 'easeOut' }} />
  </svg>
)

export const Field = ({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) => (
  <label className="field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>
)

/** Light or dark. The choice is kept on this device; main.tsx applies it before the first paint. */
export function DarkSwitch() {
  const [dark, setDark] = useState(document.documentElement.dataset.theme === 'dark')
  return <input type="checkbox" role="switch" aria-label="Dark mode" checked={dark} onChange={e => {
    const t = e.target.checked ? 'dark' : 'light'
    document.documentElement.dataset.theme = t
    localStorage.setItem('theme', t)
    setDark(e.target.checked)
  }} />
}
