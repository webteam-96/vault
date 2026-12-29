import { useRef } from 'react'
import { go, useStore } from './store'
import { Face } from './photo'
import { DarkSwitch, Icon } from './ui'

// The mobile app's menu: everything that has no place in the bar at the bottom. The web application has its left panel instead.

const PAGES: [path: string, icon: string, label: string][] = [
  ['/money', 'chart', 'Investments and net worth'], ['/bank-loans', 'bank', 'Bank loans'], ['/reminders', 'clock', 'Reminders'], ['/f/home', 'eye', 'Shared with me'], ['/partners', 'briefcase', 'Partner access'],
]
const SETTINGS: [path: string, icon: string, label: string][] = [['/profile', 'user', 'Your details'], ['/password', 'lock', 'Change password'], ['/release', 'shield', 'Release settings'], ['/account', 'gear', 'Account']]

export function Menu() {
  const { s, leave } = useStore()
  const box = useRef<HTMLDialogElement>(null)
  const close = () => box.current?.close()
  const open = () => {
    // On a computer the app is a phone-sized frame in the middle: the menu opens from the frame's edge, not the window's.
    const frame = document.querySelector('.phone')?.getBoundingClientRect()
    box.current!.style.marginRight = Math.max(0, innerWidth - (frame?.right ?? innerWidth)) + 'px'
    box.current!.showModal()
  }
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
