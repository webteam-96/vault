import { useEffect, useRef } from 'react'
import { go, useStore } from './store'
import { Face } from './photo'
import { DarkSwitch, Icon } from './ui'

// The mobile app's menu: everything that has no place in the bar at the bottom. The web application has its left panel instead.

const PAGES: [path: string, icon: string, label: string][] = [
  ['/money', 'chart', 'Investments and net worth'], ['/bank-loans', 'bank', 'Institutional loans'], ['/reminders', 'clock', 'Reminders'], ['/f/home', 'eye', 'Shared with me'], ['/partners', 'briefcase', 'Partner access'],
]
const SETTINGS: [path: string, icon: string, label: string][] = [['/profile', 'user', 'Your details'], ['/password', 'lock', 'Change password'], ['/release', 'shield', 'Release settings'], ['/account', 'gear', 'Account']]

export function Menu() {
  const { s, leave } = useStore()
  const box = useRef<HTMLDialogElement>(null)
  const close = () => box.current?.close()
  // On a computer the app is a phone-sized frame in the middle of the window. The menu lies exactly over that frame.
  const fit = () => {
    const f = document.querySelector<HTMLElement>('.phone'), d = box.current
    if (!f || !d?.open) return
    const r = f.getBoundingClientRect(), edge = f.clientLeft // the frame's own black border stays in view
    Object.assign(d.style, { left: r.left + edge + 'px', top: r.top + edge + 'px', width: f.clientWidth + 'px', height: f.clientHeight + 'px', borderRadius: Math.max(0, parseFloat(getComputedStyle(f).borderRadius) - edge) + 'px' })
  }
  const open = () => { box.current!.showModal(); fit() }
  useEffect(() => {
    addEventListener('resize', fit); addEventListener('scroll', fit, true)
    return () => { removeEventListener('resize', fit); removeEventListener('scroll', fit, true) }
  }, [])
  const waiting = s.partners.filter(p => p.status === 'invited').length
  const rows = (list: typeof PAGES) => list.map(([path, icon, label]) => (
    <a className="row" key={path} href={'#' + path} onClick={close}><Icon n={icon} /><span className="grow"><b>{label}</b></span>{path === '/partners' && waiting > 0 && <em className="count" aria-label={`${waiting} waiting`}>{waiting}</em>}</a>
  ))
  return (
    <>
      <button className="iconbtn menubtn" aria-label="Menu" aria-haspopup="dialog" onClick={open}><Icon n="menu" /></button>
      <dialog className="menu" ref={box} aria-label="Menu" onClick={e => { if (e.target === box.current) close() }}>
        <div className="menuin">
          <header>
            <a href="#/profile" onClick={close}><span className="initials"><Face photo={s.photo} initials={(s.name ?? 'V').split(' ').slice(0, 2).map(w => w[0]).join('').toUpperCase()} /></span><span className="grow"><b>{s.name || 'Add your name'}</b><small>+91 {s.phone}</small></span></a>
            <button className="iconbtn" aria-label="Close menu" onClick={close}><Icon n="x" /></button>
          </header>
          <nav aria-label="Pages">{rows(PAGES)}</nav>
          <h2>Settings</h2>
          <nav aria-label="Settings">{rows(SETTINGS)}</nav>
          <label className="row"><Icon n="moon" /><span className="grow"><b>Dark mode</b></span><DarkSwitch /></label>
          <button className="row" onClick={async () => { close(); await leave(); go('/welcome') }}><Icon n="signout" /><span className="grow"><b>Sign out</b></span></button>
        </div>
      </dialog>
    </>
  )
}
