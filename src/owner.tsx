import { useEffect, useRef, useState, useMemo } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { addDays, fmt, go, inDays, names, reminders, rupee, TODAY, useStore, whoText, type Item, type Who } from './store'
import { mustAgree } from './family'
import { Count, DarkSwitch, Doc, Field, Icon, Otp, Screen, Seal, SealAnim, Tile } from './ui'
import { DEMO, NO_SMS, putName, deleteAccount, deleteItem, getKeys, putKeys, putPasswordCopy, requestCode, requestDeleteCode, startSession, verifyCode } from './api'
import { Face, PhotoField } from './photo'
import { changePassword, createKeys, newRecoveryKey, unlock, WrongSecret } from './crypto'
import { changeAccess, fileUrl, matches, saveItem, updateItem } from './vault'
import { familySheet, signed } from './money'
import { useAddSteps } from './add'
import { Menu } from './menu'
import { left } from './networth'
import { DOCS, keep, opened, shownFields, TYPES, type Values, type DocField } from './doctypes'
import { detect, extract } from './extract'
import { DEMO as SAMPLE, openDemo, renewPassword } from './demo'
const DEMO_PHONE = SAMPLE.phone
const OPENED = DEMO_PHONE + ' v4' // the number goes up with KEY in fake.ts, so new sample data opens by itself once

const MAX_FILE = 8 * 1024 * 1024

function useObjectUrl(file?: File) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    if (!file) return
    const u = URL.createObjectURL(file)
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [file])
  return file ? url : ''
}

export function Welcome() {
  const { signedIn, refresh } = useStore()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const demo = async () => {
    setBusy(true); setErr('')
    try { await openDemo(); await refresh(); go('/home') } catch (e) { setErr((e as Error).message); setBusy(false) }
  }
  // The first visit opens the sample account by itself, so nobody starts on an empty app. After signing out it stays out.
  useEffect(() => {
    if (signedIn) return go('/home') // someone already signed in has no use for the Welcome screen
    if (!(import.meta.env.DEV || DEMO) || localStorage.getItem('vault-sample-opened') === OPENED) return
    void demo().then(() => localStorage.setItem('vault-sample-opened', OPENED))
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Screen tone="welcome" foot={signedIn ? <a className="btn light" href="#/home">Open my vault</a> : <>
      <a className="btn light" href="#/signup">Get started</a>
      {(import.meta.env.DEV || DEMO) && <button className="btn onblue" disabled={busy} onClick={demo}>{busy ? 'Opening the sample account…' : DEMO ? 'Open the sample account' : 'See a demo with sample data'}</button>}
      <p role="alert" className="err">{err}</p>
    </>}>
      <Seal size={104} />
      <h1>Everything your family will need, kept in one safe place.</h1>
      <p>Your papers, your policies, the money you have lent on trust. You decide who sees what, and when.</p>
    </Screen>
  )
}

export function SignUp() {
  const [phone, setPhone] = useState('')
  const [devCode, setDevCode] = useState<string | undefined>()
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [known, setKnown] = useState(false) // this number already has a vault, so it unlocks instead of setting one up
  const ask = async () => setDevCode((await requestCode(phone)).devCode)
  const send = async () => {
    setBusy(true); setErr('')
    try { await ask(); setSent(true) }
    catch (e) { setErr((e as Error).message) }
    finally { setBusy(false) }
  }
  return (
    <Screen title="Sign in or sign up" back="/welcome">
      {!sent && <form className="stack" onSubmit={e => { e.preventDefault(); send() }}>
        <Field label="Your mobile number">
          <span className="prefixed"><b>+91</b>
            <input type="tel" inputMode="numeric" autoComplete="tel-national" required pattern="[6-9][0-9]{9}" maxLength={10} placeholder="98220 11223"
              title="A 10-digit Indian mobile number" value={phone} onChange={e => setPhone(e.target.value.replace(/\D/g, ''))} />
          </span>
        </Field>
        <button className="btn" disabled={busy}>{busy ? 'Sending…' : 'Send code'}</button>
        <p role="alert" className="err">{err}</p>
      </form>}
      {sent && (
        <Otp to={'+91 ' + phone} onResend={ask}
          verify={async code => {
            const { hasKeys } = await verifyCode(phone, code)
            // The sample account is made on first use, so its number and password work on a new browser too.
            const sample = phone === DEMO_PHONE && (import.meta.env.DEV || DEMO)
            if (sample) await (hasKeys ? renewPassword() : openDemo())
            setKnown(hasKeys || sample)
          }} onDone={() => go(known ? '/unlock' : '/secure')}
          hint={devCode && <>{NO_SMS} Your code is <b>{devCode}</b>.</>} />
      )}
    </Screen>
  )
}

export function Secure() {
  const { refresh } = useStore()
  const [key] = useState(newRecoveryKey)
  const [pw, setPw] = useState('')
  const [show, setShow] = useState(false)
  const [noted, setNoted] = useState(false)
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const strength = pw.length < 8 ? 'Too short: use at least 8 characters' : pw.length >= 12 && /\d/.test(pw) && /[a-z]/i.test(pw) ? 'Strong' : 'Good enough'
  const copy = () => {
    navigator.clipboard?.writeText(key).catch(() => {})
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }
  // The vault key is made and wrapped on this device. Only the wrapped copies go to the server.
  const finish = async () => {
    setBusy(true); setErr('')
    try {
      const { bundle, ...keys } = await createKeys(pw, key)
      await putKeys(bundle)
      await startSession(keys)
      await refresh()
      go('/home')
    } catch (e) { setErr((e as Error).message); setBusy(false) }
  }
  return (
    <Screen title="Set password and recovery key" back="/signup"
      foot={<><p role="alert" className="err">{err}</p><button className="btn" disabled={pw.length < 8 || !noted || busy} onClick={finish}>{busy ? 'Locking your vault…' : 'Open my vault'}</button></>}>
      <Field label="Create a password" hint={pw ? strength : 'Vault cannot reset this.'}>
        <span className="prefixed">
          <input type={show ? 'text' : 'password'} autoComplete="new-password" value={pw} onChange={e => setPw(e.target.value)} />
          <button type="button" className="inline" onClick={() => setShow(!show)}>{show ? 'Hide' : 'Show'}</button>
        </span>
      </Field>
      <h2>Your recovery key</h2>
      <p>This is the only way in if you forget your password. Write it on paper.</p>
      <div className="key" aria-label={'Recovery key ' + key.replaceAll('-', ' ')}>
        {key.split('-').map((k, i) => <motion.span key={i} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.15 + i * 0.08 }}>{k}</motion.span>)}
      </div>
      <button type="button" className="btn ghost" onClick={copy}>{copied ? 'Copied' : 'Copy key'}</button>
      <label className="checkline"><input type="checkbox" checked={noted} onChange={e => setNoted(e.target.checked)} />I have written my recovery key down</label>
    </Screen>
  )
}

export function Unlock() {
  const { refresh } = useStore()
  const [using, setUsing] = useState<'password' | 'recovery'>('password')
  const [secret, setSecret] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const open = async () => {
    setBusy(true); setErr('')
    try {
      await startSession(await unlock(await getKeys(), secret, using))
      await refresh()
      go('/home')
    } catch (e) {
      setErr(e instanceof WrongSecret ? (using === 'password' ? 'That password is not right.' : 'That recovery key is not right. Check each character.') : (e as Error).message)
      setBusy(false)
    }
  }
  return (
    <Screen title="Unlock your vault" back="/signup">
      <form className="stack" onSubmit={e => { e.preventDefault(); open() }}>
        <Field label={using === 'password' ? 'Your password' : 'Your recovery key'} hint={using === 'recovery' ? 'The 24 characters you wrote down. Dashes and spaces do not matter.' : undefined}>
          <input key={using} autoFocus type={using === 'password' ? 'password' : 'text'} autoComplete={using === 'password' ? 'current-password' : 'off'} autoCapitalize="characters" required value={secret} onChange={e => setSecret(e.target.value)} />
        </Field>
        <p role="alert" className="err">{err}</p>
        <button className="btn" disabled={!secret || busy}>{busy ? 'Unlocking…' : 'Unlock'}</button>
        <button type="button" className="textlink" onClick={() => { setUsing(using === 'password' ? 'recovery' : 'password'); setSecret(''); setErr('') }}>
          {using === 'password' ? 'I forgot my password. Use my recovery key' : 'Use my password instead'}
        </button>
      </form>
    </Screen>
  )
}

export function Password() {
  const [using, setUsing] = useState<'password' | 'recovery'>('password')
  const [secret, setSecret] = useState('')
  const [pw, setPw] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [done, setDone] = useState(false)
  const save = async () => {
    setBusy(true); setErr('')
    try {
      // The vault key itself does not change, so sealed items and this device's session are untouched.
      await putPasswordCopy((await changePassword(await getKeys(), secret, using, pw)).password)
      setDone(true)
    } catch (e) {
      setErr(e instanceof WrongSecret ? (using === 'password' ? 'Your current password is not right.' : 'That recovery key is not right. Check each character.') : (e as Error).message)
      setBusy(false)
    }
  }
  if (done) return <Screen title="Change password" back="/home" foot={<a className="btn" href="#/home">Back to home</a>}><p className="banner"><Icon n="lock" /><span><b>Your password is changed.</b> Your recovery key is the same as before.</span></p></Screen>
  return (
    <Screen title="Change password" back="/account">
      <form className="stack" onSubmit={e => { e.preventDefault(); save() }}>
        <Field label={using === 'password' ? 'Current password' : 'Your recovery key'} hint={using === 'recovery' ? 'The 24 characters you wrote down. Dashes and spaces do not matter.' : undefined}>
          <input key={using} type={using === 'password' ? 'password' : 'text'} autoComplete={using === 'password' ? 'current-password' : 'off'} autoCapitalize="characters" required value={secret} onChange={e => setSecret(e.target.value)} />
        </Field>
        <Field label="New password" hint={pw.length > 0 && pw.length < 8 ? 'Too short: use at least 8 characters' : 'At least 8 characters'}>
          <input type="password" autoComplete="new-password" required minLength={8} value={pw} onChange={e => setPw(e.target.value)} />
        </Field>
        <p role="alert" className="err">{err}</p>
        <button className="btn" disabled={!secret || pw.length < 8 || busy}>{busy ? 'Changing…' : 'Change password'}</button>
        <button type="button" className="textlink" onClick={() => { setUsing(using === 'password' ? 'recovery' : 'password'); setSecret(''); setErr('') }}>
          {using === 'password' ? 'I forgot my password. Use my recovery key' : 'Use my current password instead'}
        </button>
      </form>
    </Screen>
  )
}

/** The newest papers as a slider. It moves by itself: the filling dot is the timer, so whatever pauses that animation
 *  (a finger or pointer on the cards, keyboard focus) pauses the slider. The last card opens the whole vault. */
function Papers() {
  const { s } = useStore()
  const { items } = s
  const rail = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState(0)
  const [held, setHeld] = useState(false)
  if (items.length === 0) return <div className="papers"><a className="paper1" href="#/add"><span><span><b>Your vault is empty</b><small>Start with the one file your family would look for first.</small></span><Tile kind="file" /></span></a></div>
  const newest = items.slice(0, 5)
  const count = newest.length + (items.length > newest.length ? 1 : 0)
  const step = () => { const [a, b] = rail.current!.children as unknown as HTMLElement[]; return b ? b.offsetLeft - a.offsetLeft : 1 }
  const slide = (to: number) => rail.current!.scrollTo({ left: (to % count) * step(), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  return (
    <section className={'papers' + (held ? ' still' : '')} aria-label="Your newest files">
      <div className="rail" ref={rail} onScroll={() => setAt(Math.round(rail.current!.scrollLeft / step()))}
        onTouchStart={() => setHeld(true)} onTouchEnd={() => setHeld(false)} onTouchCancel={() => setHeld(false)}>
        {newest.map((i, n) => (
          <a className={`paper1 p-${i.kind}${n === at ? ' now' : ''}`} key={i.id} href={'#/item/' + i.id}>
            <span><span><b>{i.title}</b><small>{i.type}{i.sealed ? ', sealed' : ''}</small></span><Tile kind={i.kind} sealed={i.sealed} /></span>
            <span className="meta"><small><Icon n={i.who === 'me' ? 'lock' : 'family'} size={16} /><span>{i.who === 'me' ? 'Only you' : (i.who === 'now' ? 'Now: ' : 'Later: ') + names(s, i.members)}</span></small>{i.reminder && <small><Icon n="clock" size={16} />{inDays(i.reminder)}</small>}</span>
          </a>
        ))}
        {count > newest.length && <a className={'paper1 all' + (at === count - 1 ? ' now' : '')} href="#/vault"><b>See all {items.length} files</b><Icon n="next" /></a>}
      </div>
      {count > 1 && <div className="railnav">
        <button className="iconbtn" aria-label="Previous file" onClick={() => slide(at + count - 1)}><Icon n="back" size={20} /></button>
        <span className="dots" aria-hidden="true">{Array.from({ length: count }, (_, i) => <i key={i} className={i === at ? 'on' : ''}>{i === at && <u onAnimationEnd={() => slide(at + 1)} />}</i>)}</span>
        <button className="iconbtn" aria-label="Next file" onClick={() => slide(at + 1)}><Icon n="next" size={20} /></button>
      </div>}
    </section>
  )
}

export function Home() {
  const { s, leave } = useStore()
  const sum = (d: string) => s.loans.filter(l => l.dir === d && l.status !== 'disputed' && !l.repaid).reduce((a, l) => a + l.amount, 0)
  const next = reminders(s).slice(0, 3)
  const waiting = s.loans.filter(l => l.status === 'waiting' && !l.repaid).length
  return (
    <Screen tabs>
      <div className="hero">
        <div className="hello">
          <span><h1>Namaste{s.name ? ', ' + s.name.split(' ')[0] : ''}</h1><small>{new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}</small></span>
          <span className="heroend">
            <a className="iconbtn" href="#/reminders" aria-label="Reminders"><Icon n="bell" /></a>
            <Menu />
          </span>
        </div>
        <a className="findbar" href="#/vault"><Icon n="search" size={20} />Search your vault</a>
      </div>
      <Papers />
      {s.alert && <a className="banner bad" href="#/alert"><Icon n="alert" /><span><b>Your death has been reported.</b> See who reported it and cancel it.</span></a>}
      {s.family.filter(mustAgree).map(f => <a className="banner bad" key={f.memberId} href="#/f/home"><Icon n="alert" /><span><b>{f.ownerName}'s death has been reported.</b> You are a trusted person. Open this to confirm it.</span></a>)}
      {s.family.length > 0 && <a className="banner" href="#/f/home"><Icon n="family" /><span><b>Shared with you.</b> See what {s.family.map(f => f.ownerName).join(' and ')} shared with you.</span></a>}
      {s.partners.some(p => p.status === 'invited') && <a className="banner" href="#/partners"><Icon n="eye" /><span><b>{s.partners.find(p => p.status === 'invited')!.firm} asked to see your status.</b> Allow or decline.</span></a>}
      <div className="headrow"><h2>Money</h2><a href="#/loans">Loan tracker</a></div>
      <a className="ledger" href="#/loans">
        <span><small>You have lent</small><b><Count to={sum('lent')} /></b></span>
        <span><small>You owe</small><b><Count to={sum('borrowed')} /></b></span>
        {waiting > 0 && <em>{waiting} {waiting === 1 ? 'loan is' : 'loans are'} waiting for an answer</em>}
      </a>
      <div className="tray">
        <a className="row" href="#/money"><Icon n="chart" /><span className="grow"><b>{s.familyMoney.length || s.familyDebts.length ? 'Family net worth' : 'Net worth'}</b><small>What you own, minus what you owe</small></span><b className="amt">{signed(familySheet(s).net)}</b></a>
        <a className="row" href="#/bank-loans"><Icon n="bank" /><span className="grow"><b>Bank loans</b><small>{s.debts.length ? 'Still to pay' : 'Home, car, gold loan and more'}</small></span>{s.debts.length > 0 && <b className="amt">{rupee(left(s.debts))}</b>}</a>
      </div>
      <div className="headrow"><h2>Coming up</h2><a href="#/reminders">See all</a></div>
      {next.length === 0 ? <p className="empty">Nothing coming up. Add a renewal date to a file or a loan and we will remind you in good time.</p> : (
        <div className="tray">
          {next.map(r => <a className="row" key={r.href} href={r.href}><Icon n="clock" /><span className="grow"><b>{r.label}</b><small>{r.sub}</small></span><span className="end"><b className="soon">{inDays(r.date)}</b><time>{fmt(r.date)}</time></span></a>)}
        </div>
      )}
    </Screen>
  )
}

const initials = (name?: string | null) => (name ?? '').split(' ').filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('') || 'V'

export function Account() {
  const { s, leave } = useStore()
  return (
    <Screen title="Your account" back="/home">
      <div className="profile">
        <span className="initials"><Face photo={s.photo} initials={initials(s.name)} /></span>
        <span className="grow"><b>{s.name || 'Add your name'}</b>{s.phone && <small>+91 {s.phone}</small>}<small>{s.items.length} {s.items.length === 1 ? 'file' : 'files'}, {s.members.length} family {s.members.length === 1 ? 'member' : 'members'}</small></span>
      </div>
      <div className="tray">
        <a className="row" href="#/profile"><i className="ico q1"><Icon n="family" size={20} /></i><span className="grow"><b>Edit your details</b></span><Icon n="next" /></a>
        <a className="row" href="#/password"><i className="ico q1"><Icon n="lock" size={20} /></i><span className="grow"><b>Change password</b></span><Icon n="next" /></a>
        <a className="row" href="#/partners"><i className="ico q4"><Icon n="briefcase" size={20} /></i><span className="grow"><b>Partner access</b><small>Your accountant or adviser</small></span><Icon n="next" /></a>
        <label className="row"><i className="ico q4"><Icon n="eye" size={20} /></i><span className="grow"><b>Dark mode</b></span><DarkSwitch /></label>
        <button className="row" onClick={async () => { await leave(); go('/welcome') }}><i className="ico q0"><Icon n="signout" size={20} /></i><span className="grow"><b>Sign out</b></span></button>
        <a className="row danger" href="#/delete-account"><i className="ico q5"><Icon n="trash" size={20} /></i><span className="grow"><b>Delete account</b><small>Removes your vault forever</small></span><Icon n="next" /></a>
      </div>
    </Screen>
  )
}

export function Profile() {
  const { s, up, refresh } = useStore()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  return (
    <Screen title="Your details" back="/account" foot={<><p role="alert" className="err">{err}</p><button className="btn" form="details" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button></>}>
      <form id="details" className="stack" onSubmit={async e => {
        e.preventDefault()
        setBusy(true); setErr('')
        try { await putName(String(new FormData(e.currentTarget).get('name')).trim()); await refresh(); go('/account') } catch (x) { setErr((x as Error).message); setBusy(false) }
      }}>
        <PhotoField photo={s.photo} initials={initials(s.name)} onSaved={photo => up({ photo })} />
        <Field label="Your name"><input name="name" required maxLength={80} autoComplete="name" defaultValue={s.name ?? ''} /></Field>
        <Field label="Mobile number"><input value={'+91 ' + (s.phone ?? '')} readOnly disabled /></Field>
      </form>
    </Screen>
  )
}

export function DeleteAccount() {
  const { s, leave } = useStore()
  const [devCode, setDevCode] = useState<string>()
  const [sent, setSent] = useState(false)
  const [err, setErr] = useState('')
  const ask = async () => setDevCode((await requestDeleteCode()).devCode)
  const send = async () => {
    setErr('')
    try { await ask(); setSent(true) } catch (e) { setErr((e as Error).message) }
  }
  const n = (k: number, one: string, many: string) => `${k} ${k === 1 ? one : many}`
  return (
    <Screen title="Delete account" back="/account" tone="grave">
      <p className="lead"><b>This deletes your vault forever.</b></p>
      <p>{n(s.items.length, 'item', 'items')}, {n(s.members.length, 'family member', 'family members')} and {n(s.loans.length, 'loan', 'loans')} are removed. Your family will never receive what you left for them. No one at Vault can bring it back.</p>
      {!sent ? <button className="btn danger" onClick={send}>Send me a code to delete</button>
        : <Otp to="your mobile number" onResend={ask} celebrate={false} hint={devCode && <>{NO_SMS} Your code is <b>{devCode}</b>.</>}
            copy={{ verify: 'Delete my account forever', successTitle: 'Account deleted', successText: 'Your vault and everything in it has been removed.', footnote: 'Confirmed with a one-time code' }}
            verify={deleteAccount} onDone={async () => { await leave(); go('/welcome') }} />}
      <p role="alert" className="err">{err}</p>
    </Screen>
  )
}

export function Vault() {
  const { s, up } = useStore()
  const [tab, setTab] = useState<'family' | 'business'>(s.items.find(i => i.id === s.newId)?.tab ?? 'family')
  const fresh = s.newId
  useEffect(() => () => up({ newId: undefined }), []) // the arrival animation plays once
  const [q, setQ] = useState('')
  const items = q.trim() ? s.items.filter(i => matches(i, q)) : s.items.filter(i => i.tab === tab)
  return (
    <Screen title="My vault" back="/home" tabs>
      {s.items.length > 0 && <label className="search"><Icon n="search" size={18} /><input type="search" placeholder="Search your vault" aria-label="Search your vault" value={q} onChange={e => setQ(e.target.value)} /></label>}
      <div className="tabs" role="tablist" hidden={!!q.trim()}>
        {(['family', 'business'] as const).map(t => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}>
            {t === 'family' ? 'Family' : 'Business'}
            {tab === t && <motion.i layoutId="tab-line" transition={{ type: 'spring', stiffness: 500, damping: 38 }} />}
          </button>
        ))}
      </div>
      {items.length === 0 ? <p className="empty">{q.trim() ? `Nothing matches “${q.trim()}”.` : 'Nothing here yet.'}</p> : (
        <div className="tray">
          {items.map(i => (
            <motion.a layout className="row" key={i.id} href={'#/item/' + i.id}
              initial={i.id === fresh ? { opacity: 0, y: -28 } : false} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, ease: 'easeOut' }}>
              <Tile kind={i.kind} sealed={i.sealed} />
              <span className="grow"><b>{i.title}</b><small>{whoText(s, i)}</small></span>
              {i.reminder ? <span className="end"><small>Renews</small><time>{fmt(i.reminder).replace(/ \d{4}$/, '')}</time></span> : <Icon n="next" />}
            </motion.a>
          ))}
        </div>
      )}
    </Screen>
  )
}

// The stored photo or file, fetched and (if sealed) opened on this device.
function FileView({ item }: { item: Item }) {
  const [url, setUrl] = useState('')
  const [err, setErr] = useState('')
  useEffect(() => {
    let made = '', gone = false
    fileUrl(item).then(u => { made = u; if (gone) URL.revokeObjectURL(u); else setUrl(u) }).catch(e => setErr((e as Error).message))
    return () => { gone = true; if (made) URL.revokeObjectURL(made) }
  }, [item.id])
  if (err) return <p className="banner bad"><Icon n="alert" /><span><b>The file could not be opened.</b> {err}</span></p>
  if (!url) return <div className="preview"><p className="hint">Opening the file…</p></div>
  return item.fileType?.startsWith('image/')
    ? <img className="photo" src={url} alt={'Photo of ' + item.title} />
    : <a className="btn ghost" href={url} target="_blank" rel="noreferrer">Open {item.fileName ?? 'the file'}</a>
}

export function ItemDetail({ id, readOnly }: { id: string; readOnly?: boolean }) {
  const { s, up, refresh } = useStore()
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const from = readOnly ? s.family.find(f => f.items.some(x => x.id === id)) : undefined
  const i = readOnly ? from?.items.find(x => x.id === id) : s.items.find(x => x.id === id)
  const back = readOnly ? '/f/home' : '/vault'
  if (!i) return <Screen title="Item" back={back}><p className="empty">We could not find this item. It may have been deleted.</p></Screen>
  return (
    <Screen title={i.title} back={back}
      foot={!readOnly && (asking ? (
        <div role="alertdialog" aria-labelledby="del-q" className="stack">
          <p id="del-q"><b>Delete {i.title} forever?</b> It cannot be brought back{i.members.length ? ', and the family members you chose will never receive it' : ''}.</p>
          <p role="alert" className="err">{err}</p>
          <div className="pair">
            <button className="btn ghost" autoFocus disabled={busy} onClick={() => setAsking(false)}>Keep it</button>
            <button className="btn danger" disabled={busy} onClick={async () => {
              setBusy(true); setErr('')
              try { await deleteItem(i.id); go('/vault'); await refresh() } catch (e) { setErr((e as Error).message); setBusy(false) }
            }}>{busy ? 'Deleting…' : 'Delete forever'}</button>
          </div>
        </div>
      ) : (
        <div className="stack">
          <div className="pair">
            <button className="btn ghost" onClick={() => { up({ draft: { ...i, editId: i.id, editing: true } }); go('/details') }}>Edit details</button>
            <button className="btn ghost" onClick={() => { up({ draft: { editId: i.id, who: i.who, members: i.members } }); go('/who') }}>Give access</button>
          </div>
          <button className="textlink bad" onClick={() => setAsking(true)}>Delete this item</button>
        </div>
      ))}>
      {i.hasFile ? <FileView item={i} /> : <div className="preview"><Doc big sealed={i.sealed} /></div>}
      <p className={'kindline' + (i.sealed ? ' sealed' : '')}>
        <Icon n={i.sealed ? 'lock' : 'eye'} size={18} />
        {i.sealed ? 'Sealed. No one at Vault can open this.' : 'Smart. The app reads this for reminders and search.'}
      </p>
      <dl className="facts">
        <div><dt>Type</dt><dd>{i.type}</dd></div>
        {i.fields.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
        {i.reminder && <div><dt>Reminder</dt><dd>{fmt(addDays(i.reminder, -14))}</dd></div>}
      </dl>
      {!readOnly && <><h2>Who sees it</h2><p>{whoText(s, i)}</p></>}
      {readOnly && <p className="hint">Shared with you by {from?.ownerName}. Only you and the people they chose can see it.</p>}
    </Screen>
  )
}

/** Starts a new paper, for the mobile screen and the web page. */
export function useStart() {
  const { up } = useStore()
  const [err, setErr] = useState('')
  const start = (kind: 'photo' | 'file', to: string, file?: File, is?: { type: string; doc: string }) => {
    if (!file) return
    if (!/^image\/|^application\/pdf$/.test(file.type)) return setErr(`${file.name} is not a PDF or a picture. Choose another file.`)
    if (file.size > MAX_FILE) return setErr(`${file.name} is larger than 8 MB. Choose a smaller file.`)
    const named = is && is.doc !== 'Something else' ? is.doc : kind === 'file' ? file.name.replace(/\.\w+$/, '') : ''
    up({ draft: { kind, file, title: named, ...(is && { type: is.type, raw: { date: '', amount: '', note: '', doc: is.doc } }) } })
    go(to)
  }
  const note = () => { up({ draft: { kind: 'note' } }); go('/details') }
  return { err, start, note }
}

export function Add() {
  const { body, back } = useAddSteps()
  return <Screen title="Add a file" back={back ?? '/vault'}>{body}</Screen>
}

export function Photo() {
  const { s, up } = useStore()
  const file = s.draft.file
  const url = useObjectUrl(file)
  if (!file) return <Screen title="Take a photo" back="/add"><p className="empty">No photo yet.</p><a className="btn" href="#/add">Back to Add a file</a></Screen>
  return (
    <Screen title="Take a photo" back="/add" tone="camera"
      foot={<div className="pair">
        <label className="btn ghost">Retake
          <input type="file" className="sr" accept="image/*" capture="environment" onChange={e => { const f = e.target.files?.[0]; if (f && f.size <= MAX_FILE) up({ draft: { ...s.draft, file: f } }) }} />
        </label>
        <button className="btn light" onClick={() => go('/details')}>Use this photo</button>
      </div>}>
      <div className="finder">{url && <img src={url} alt="The photo you just took" />}</div>
      <p>Can you read every word?</p>
    </Screen>
  )
}

export function Details() {
  const { s, up, refresh } = useStore()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const d = s.draft
  const kind = d.kind ?? 'note'
  const paper = kind !== 'note'
  const url = useObjectUrl(d.file?.type.startsWith('image/') ? d.file : undefined)
  const field = (name: string) => d.fields?.find(f => f[0] === name)?.[1] ?? ''
  const [was] = useState(() => opened(d))
  const [tab, setTab] = useState(d.tab ?? 'family')
  const [title, setTitle] = useState(d.title ?? '')
  const [type, setType] = useState(was.type)
  const [doc, setDoc] = useState(was.doc)
  // Going back to this step: a box that was left empty stays empty, even if the file has something for it.
  // A new file whose type was chosen first has no values yet: nothing may hide what is read from it.
  const [typed, setTyped] = useState<Values>(() => d.editing ? was.values : d.raw?.values ? { ...Object.fromEntries((DOCS[was.type]?.[was.doc] ?? []).map(f => [f.id, ''])), ...was.values } : {})
  const [more, setMore] = useState(was.extra)
  const [text, setText] = useState('')
  const [read, setRead] = useState<'' | 'reading' | 'done' | 'locked' | 'wrong' | 'failed' | 'old'>('')
  const chosen = useRef(!!was.type) // the person's own choice of document is never changed
  const look = async (password?: string) => {
    if (!d.file) return
    setRead('reading')
    try {
      const { readText } = await import('./read')
      const words = await readText(d.file, password)
      const k = detect(words)
      if (k && !chosen.current) { setType(k.type); setDoc(k.doc) }
      setText(words); setRead('done')
    } catch (e) { setRead(/dynamically imported|module script/i.test((e as Error).message) ? 'old' : (e as Error).message === 'This PDF has a password.' ? ((e as { wrong?: boolean }).wrong ? 'wrong' : 'locked') : 'failed') }
  }
  useEffect(() => { if (paper && !d.editing) look() }, [])
  const found = useMemo(() => (text && doc ? extract(type, doc, text) : {}), [text, type, doc])
  const v: Values = { ...found, ...typed }
  // Items saved before `raw` existed fall back to what can be read from their fields.
  const [note, setNote] = useState(d.raw?.note ?? (field('Note') || field('Notes')))
  const [remind, setRemind] = useState(d.editing ? !!d.reminder : true)
  const form = DOCS[type]?.[doc] ?? []
  const date = form.some(f => f.kind === 'due') ? v.due ?? '' : ''
  const next = async () => {
    const text = note.trim()
    const extra = more.map(([a, b]): [string, string] => [a.trim(), b.trim()]).filter(([a, b]) => a && b)
    const draft = paper ? {
      ...d, kind, tab, title: title.trim(), type, reminder: !d.sealed && remind && date > TODAY ? date : undefined,
      fields: [...shownFields(type, doc, v), ...extra, ...(text ? [['Notes', text] as [string, string]] : [])],
      raw: { date, amount: keep(type, doc, v).amount ?? '', note: text, doc, values: keep(type, doc, v), extra },
    } : {
      ...d, kind, tab, title: title.trim(), type: d.type ?? 'Note', raw: { date: '', amount: '', ...d.raw, note: text },
      fields: [...(d.fields ?? []).filter(f => f[0] !== 'Note' && f[0] !== 'Notes'), ['Note', text] as [string, string]],
    }
    if (!d.editing) { up({ draft }); return go('/who') }
    setBusy(true); setErr('')
    try {
      await updateItem(s.items.find(i => i.id === d.editId)!, draft)
      await refresh()
      go('/item/' + d.editId)
    } catch (e) { setErr((e as Error).message); setBusy(false) }
  }
  const ready = title.trim() && (paper ? doc : note.trim())
  const looks = read === 'done' && doc ? detect(text) : undefined // only a suggestion: the person's own choice stands
  const got = form.filter(f => found[f.id]).length
  const pick = (t: string, x: string) => { chosen.current = true; setType(t); setDoc(x) }
  const mark = (f: DocField) => read !== 'done' ? f.hint
    : found[f.id] && typed[f.id] === undefined ? <span className="found"><Icon n="check" size={16} />Found in your file</span>
    : !found[f.id] && !v[f.id] ? `Not found in your file. Type it here.${f.hint ? ' ' + f.hint : ''}` : f.hint
  return (
    <Screen title={d.editing ? 'Edit details' : 'Check the details'} back={d.editing ? '/item/' + d.editId : '/add'} foot={<><p role="alert" className="err">{err}</p><button className="btn" disabled={busy || !ready} onClick={next}>{busy ? 'Saving…' : d.editing ? 'Save' : 'Continue'}</button></>}>
      {paper && !d.editing && <div className="preview">{url ? <img src={url} alt="" /> : <Doc big />}</div>}
      {read === 'reading' && <p className="banner" role="status"><i className="spin" /><span><b>Reading your file…</b> This can take up to 20 seconds. You can start typing.</span></p>}
      {read === 'done' && <p className="banner" role="status"><Icon n={got ? 'check' : 'eye'} /><span>{!doc ? <><b>Which document is this?</b> Choose it below, and we will fill in what we can read.</>
        : got ? <><b>We filled in {got} of {form.length} details.</b> Please check them{got < form.length ? ' and type the rest' : ''}.</> : <><b>We could not read the details.</b> Please type them below.</>}</span></p>}
      {looks && looks.doc !== doc && <div className="banner bad"><Icon n="alert" /><span><b>This looks like: {looks.doc}.</b> You chose: {doc}. <button type="button" className="textlink" onClick={() => { pick(looks.type, looks.doc); if (title === doc) setTitle(looks.doc) }}>Change it to {looks.doc}</button></span></div>}
      {read === 'failed' && <p className="banner" role="status"><Icon n="alert" /><span><b>We could not read this file.</b> Use a clear JPG, PNG or PDF, or type the details below. <button type="button" className="textlink" onClick={() => look()}>Try again</button></span></p>}
      {read === 'old' && <p className="banner bad" role="alert"><Icon n="alert" /><span><b>Vault was updated while this page was open.</b> Reload it, then add the file again. <button type="button" className="textlink" onClick={() => location.reload()}>Reload</button></span></p>}
      {(read === 'locked' || read === 'wrong') && (
        <form className="panel unlock" onSubmit={e => { e.preventDefault(); look(new FormData(e.currentTarget).get('pdfpass') as string) }}>
          <Field label="This PDF has a password" hint="For an e-Aadhaar: the first 4 letters of the name in capitals, then the year of birth. We do not save it."><input name="pdfpass" required autoComplete="off" /></Field>
          <button className="btn ghost">Open and read it</button>
          {read === 'wrong' && <p role="alert" className="err">That password did not open the file. Try again, or type the details below.</p>}
        </form>
      )}
      <Field label={paper ? 'File name' : 'Title'}><input value={title} onChange={e => setTitle(e.target.value)} maxLength={80} autoComplete="off" /></Field>
      {paper && <>
        <Field label="Type"><select value={type} onChange={e => pick(e.target.value, '')}><option value="" disabled>Choose one</option>{TYPES.map(t => <option key={t}>{t}</option>)}</select></Field>
        {type && <Field label="Which document"><select value={doc} onChange={e => pick(type, e.target.value)}><option value="" disabled>Choose one</option>{Object.keys(DOCS[type]).map(t => <option key={t}>{t}</option>)}</select></Field>}
        {form.map(f => {
          const set = (x: string) => setTyped({ ...typed, [f.id]: x })
          return (
            <Field key={doc + f.id} label={f.label + (f.kind === 'money' ? ' (₹)' : '')} hint={f.kind === 'due' && v.due && v.due <= TODAY ? 'This date has passed, so there is no reminder.' : mark(f)}>
              {f.kind === 'date' || f.kind === 'due' ? <input type="date" max={f.kind === 'date' && f.id === 'issued' ? TODAY : undefined} value={v[f.id] ?? ''} onChange={e => set(e.target.value)} />
                : f.kind === 'money' || f.digits ? <input inputMode="numeric" autoComplete="off" maxLength={f.digits ?? 12} value={v[f.id] ?? ''} onChange={e => set(e.target.value.replace(/\D/g, ''))} />
                : <input autoComplete="off" maxLength={120} value={v[f.id] ?? ''} onChange={e => set(e.target.value)} />}
            </Field>
          )
        })}
        {doc && more.map(([a, b], i) => {
          const set = (x: [string, string]) => setMore(more.map((o, j) => (j === i ? x : o)))
          return (
            <div className="extra" key={i}>
              <Field label="Detail"><input placeholder="For example, Father's name" autoComplete="off" maxLength={40} value={a} onChange={e => set([e.target.value, b])} /></Field>
              <Field label="Value"><input autoComplete="off" maxLength={120} value={b} onChange={e => set([a, e.target.value])} /></Field>
              <button type="button" className="iconbtn" aria-label={'Remove ' + (a || 'this detail')} onClick={() => setMore(more.filter((_, j) => j !== i))}><Icon n="trash" size={20} /></button>
            </div>
          )
        })}
        {doc && more.length < 10 && <button type="button" className="btn ghost add" onClick={() => setMore([...more, ['', '']])}><Icon n="plus" size={18} />Add another detail</button>}
      </>}
      <Field label={paper ? 'Notes' : 'Note'}><textarea rows={paper ? 3 : 6} value={note} onChange={e => setNote(e.target.value)} maxLength={2000} /></Field>
      <fieldset><legend>Keep it under</legend>
        <div className="seg">
          {(['family', 'business'] as const).map(t => <label key={t}><input type="radio" name="tab" checked={tab === t} onChange={() => setTab(t)} />{t === 'family' ? 'Family' : 'Business'}</label>)}
        </div>
      </fieldset>
      {paper && date > TODAY && !d.sealed && (
        <label className="switchline">
          <span><b>Reminder</b><small>{remind ? `We will remind you on ${fmt(addDays(date, -14))}, 14 days before.` : 'Off'}</small></span>
          <input type="checkbox" role="switch" checked={remind} onChange={e => setRemind(e.target.checked)} />
        </label>
      )}
    </Screen>
  )
}

const WHO: [Who, string, string][] = [
  ['now', 'Share now', 'The people you pick can see it today.'],
  ['after', 'After my death', 'The people you pick see it only when Vault releases it.'],
  ['me', 'Only me', 'No one else sees it, now or later.'],
]
export function WhoSees() {
  const { s, up, refresh } = useStore()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const d = s.draft
  const [who, setWho] = useState<Who>(d.who ?? 'after')
  const [members, setMembers] = useState<string[]>(d.members ?? [])
  const toggle = (id: string) => setMembers(m => (m.includes(id) ? m.filter(x => x !== id) : [...m, id]))
  const ok = who === 'me' || members.length > 0
  const save = async () => {
    if (!d.editId) { up({ draft: { ...d, who, members: who === 'me' ? [] : members } }); return go('/seal') }
    setBusy(true); setErr('')
    try {
      await changeAccess(s.items.find(i => i.id === d.editId)!, who, members, s.members)
      await refresh()
      go('/item/' + d.editId)
    } catch (e) { setErr((e as Error).message); setBusy(false) }
  }
  const waiting = who !== 'me' && members.some(id => !s.members.find(m => m.id === id)?.joined)
  return (
    <Screen title="Who sees it" back={d.editId ? '/item/' + d.editId : '/details'} foot={<><p role="alert" className="err">{err}</p><button className="btn" disabled={!ok || busy} onClick={save}>{busy ? 'Saving…' : d.editId ? 'Save' : 'Continue'}</button></>}>
      <fieldset className="opts"><legend className="sr">When others can see it</legend>
        {WHO.map(([v, label, sub]) => <label className="opt" key={v}><input type="radio" name="who" checked={who === v} onChange={() => setWho(v)} /><span><b>{label}</b><small>{sub}</small></span></label>)}
      </fieldset>
      <AnimatePresence initial={false}>
        {who !== 'me' && (
          <motion.fieldset className="clip" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.25, ease: 'easeOut' }}>
            <legend>Pick family members</legend>
            {s.members.length === 0 && <p className="banner"><Icon n="family" /><span>You have not added anyone yet. <a href="#/invite">Invite a family member</a>, then come back.</span></p>}
            <div className="tray">
              {s.members.map(m => <label className="row" key={m.id}><span className="grow"><b>{m.name}</b><small>{m.relation}</small></span><input type="checkbox" checked={members.includes(m.id)} onChange={() => toggle(m.id)} /></label>)}
            </div>
            {waiting && <p className="hint">Someone you picked has not joined Vault yet. They can open this once they sign up with their number.</p>}
            <div className="chips" aria-live="polite">
              <AnimatePresence>
                {members.map(id => <motion.span layout className="chip" key={id} initial={{ scale: 0.7, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.7, opacity: 0 }} transition={{ type: 'spring', stiffness: 500, damping: 28 }}>{names(s, [id])}</motion.span>)}
              </AnimatePresence>
            </div>
          </motion.fieldset>
        )}
      </AnimatePresence>
    </Screen>
  )
}

export function SealChoice() {
  const { s, refresh } = useStore()
  const d = s.draft
  const [sealed, setSealed] = useState(true)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  if (!d.title) return <Screen title="Seal it or keep it smart" back="/add"><p className="empty">There is nothing to save yet.</p><a className="btn" href="#/add">Add a file</a></Screen>
  // A sealed item is encrypted here, on this device, before anything is sent.
  const save = async () => {
    setBusy(true); setErr('')
    try {
      await refresh(await saveItem(d, sealed, s.members))
      go('/saved')
    } catch (e) { setErr((e as Error).message); setBusy(false) }
  }
  return (
    <Screen title="Seal it or keep it smart" back="/who"
      foot={<><p role="alert" className="err">{err}</p><button className="btn" disabled={busy} onClick={save}>{busy ? (sealed ? 'Sealing…' : 'Saving…') : sealed ? 'Seal it' : 'Keep it smart'}</button></>}>
      <fieldset className="opts"><legend className="sr">How Vault keeps this item</legend>
        <label className="opt"><input type="radio" name="seal" checked={sealed} onChange={() => setSealed(true)} /><Seal size={36} /><span><b>Seal it</b><small>No one at Vault can open it. No reminders.</small></span></label>
        <label className="opt"><input type="radio" name="seal" checked={!sealed} onChange={() => setSealed(false)} /><Icon n="eye" size={32} /><span><b>Keep it smart</b><small>Vault can read it, to remind you and to search.</small></span></label>
      </fieldset>
      {sealed && d.reminder && <p className="banner"><Icon n="bell" /><span>Sealing turns off the renewal reminder for {fmt(d.reminder)}, because the app cannot read a sealed item.</span></p>}
    </Screen>
  )
}

export function Saved() {
  const { s, up } = useStore()
  const i = s.items.find(x => x.id === s.newId) ?? s.items[0]
  useEffect(() => up({ draft: {} }), []) // the next file starts from the first step
  if (!i) return <Screen title="Item saved" back="/vault"><p className="empty">Nothing has been saved yet.</p></Screen>
  return (
    <Screen back="/vault" foot={<a className="btn" href="#/vault">Go to my vault</a>} tone="center">
      <SealAnim sealed={i.sealed} />
      <h1>{i.sealed ? 'Sealed and saved' : 'Saved'}</h1>
      <p><b>{i.title}</b> is in your {i.tab === 'family' ? 'Family' : 'Business'} vault.</p>
      <dl className="facts">
        <div><dt>Who sees it</dt><dd>{whoText(s, i)}</dd></div>
        <div><dt>Reminder</dt><dd>{i.reminder ? fmt(addDays(i.reminder, -14)) : i.sealed ? 'None. Sealed items have no reminders' : 'None'}</dd></div>
      </dl>
    </Screen>
  )
}

export function Reminders() {
  const { s } = useStore()
  const all = reminders(s)
  return (
    <Screen title="Reminders" back="/home" tabs>
      {all.length === 0 ? <p className="empty">Nothing coming up. Add a renewal date to a file or a loan and we will remind you in good time.</p> : (
        <div className="tray">
          {all.map(r => <a className="row" key={r.href} href={r.href}><Icon n="clock" /><span className="grow"><b>{r.label}</b><small>{r.sub}{r.date < addDays(TODAY, 45) ? ', soon' : ''}</small></span><time>{fmt(r.date)}</time></a>)}
        </div>
      )}
    </Screen>
  )
}
