import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { addDays, fmt, go, names, reminders, TODAY, useStore, whoText, type Item, type Who } from './store'
import { Count, Doc, Field, Icon, Otp, Screen, Seal, SealAnim } from './ui'
import { getKeys, putKeys, requestCode, session, verifyCode } from './api'
import { createKeys, newRecoveryKey, unlock, WrongSecret } from './crypto'

export const Welcome = () => (
  <Screen tone="welcome" foot={<a className="btn light" href="#/signup">Get started</a>}>
    <Seal size={104} />
    <h1>Everything your family will need, kept in one safe place.</h1>
    <p>Papers, policies and money lent on trust. You choose who sees each one, and when.</p>
  </Screen>
)

export function SignUp() {
  const [phone, setPhone] = useState('')
  const [devCode, setDevCode] = useState<string | undefined>()
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const send = async () => {
    setBusy(true); setErr('')
    try { setDevCode((await requestCode(phone)).devCode); setSent(true) }
    catch (e) { setErr((e as Error).message) }
    finally { setBusy(false) }
  }
  return (
    <Screen title="Sign up" back="/welcome">
      <form className="stack" onSubmit={e => { e.preventDefault(); send() }}>
        <Field label="Your mobile number">
          <span className="prefixed"><b>+91</b>
            <input type="tel" inputMode="numeric" autoComplete="tel-national" required pattern="[6-9][0-9]{9}" maxLength={10} placeholder="98220 11223"
              title="A 10-digit Indian mobile number" value={phone} disabled={sent} onChange={e => setPhone(e.target.value.replace(/\D/g, ''))} />
          </span>
        </Field>
        {!sent && <button className="btn" disabled={busy}>{busy ? 'Sending…' : 'Send code'}</button>}
      </form>
      <p role="alert" className="err">{err}</p>
      {sent && (
        <Otp to={'+91 ' + phone} label="Continue" onResend={send}
          verify={async code => { const r = await verifyCode(phone, code); go(r.hasKeys ? '/unlock' : '/secure') }}
          hint={devCode && <>Development build: no SMS is sent. Your code is <b>{devCode}</b>.</>} />
      )}
    </Screen>
  )
}

export function Secure() {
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
      const { vaultKey, bundle } = await createKeys(pw, key)
      await putKeys(bundle)
      session.vaultKey = vaultKey
      go('/home')
    } catch (e) { setErr((e as Error).message); setBusy(false) }
  }
  return (
    <Screen title="Set password and recovery key" back="/signup"
      foot={<><p role="alert" className="err">{err}</p><button className="btn" disabled={pw.length < 8 || !noted || busy} onClick={finish}>{busy ? 'Locking your vault…' : 'Open my vault'}</button></>}>
      <Field label="Create a password" hint={pw ? strength : 'Only you know this. Vault cannot see it or reset it.'}>
        <span className="prefixed">
          <input type={show ? 'text' : 'password'} autoComplete="new-password" value={pw} onChange={e => setPw(e.target.value)} />
          <button type="button" className="inline" onClick={() => setShow(!show)}>{show ? 'Hide' : 'Show'}</button>
        </span>
      </Field>
      <h2>Your recovery key</h2>
      <p>If you forget your password, this key is the only way back in. Write it on paper and keep it somewhere safe.</p>
      <div className="key" aria-label={'Recovery key ' + key.replaceAll('-', ' ')}>
        {key.split('-').map((k, i) => <motion.span key={i} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.15 + i * 0.08 }}>{k}</motion.span>)}
      </div>
      <button type="button" className="btn ghost" onClick={copy}>{copied ? 'Copied' : 'Copy key'}</button>
      <label className="checkline"><input type="checkbox" checked={noted} onChange={e => setNoted(e.target.checked)} />I have written my recovery key down</label>
    </Screen>
  )
}

export function Unlock() {
  const [using, setUsing] = useState<'password' | 'recovery'>('password')
  const [secret, setSecret] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const open = async () => {
    setBusy(true); setErr('')
    try {
      session.vaultKey = await unlock(await getKeys(), secret, using)
      go('/home')
    } catch (e) {
      setErr(e instanceof WrongSecret ? (using === 'password' ? 'That password is not right.' : 'That recovery key is not right. Check each character.') : (e as Error).message)
      setBusy(false)
    }
  }
  return (
    <Screen title="Unlock your vault" back="/signup">
      <form className="stack" onSubmit={e => { e.preventDefault(); open() }}>
        <p>Welcome back. Your vault is locked with a key only you hold.</p>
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

export function Home() {
  const { s } = useStore()
  const sum = (d: string) => s.loans.filter(l => l.dir === d && l.status !== 'disputed').reduce((a, l) => a + l.amount, 0)
  const next = reminders(s).slice(0, 3)
  return (
    <Screen tabs>
      <div className="hello">
        <h1>Namaste, Mahesh</h1>
        <a className="iconbtn" href="#/reminders" aria-label="Reminders"><Icon n="bell" /></a>
      </div>
      {s.claim.stage === 'raised' && (
        <a className="banner bad" href="#/alert"><Icon n="alert" /><span><b>Your death has been reported.</b> See who raised it and cancel it.</span></a>
      )}
      <a className="ledger" href="#/loans">
        <span><small>You have lent</small><b><Count to={sum('lent')} /></b></span>
        <span><small>You owe</small><b><Count to={sum('borrowed')} /></b></span>
      </a>
      <div className="tray">
        <a className="row" href="#/vault"><Icon n="vault" /><span className="grow"><b>My vault</b><small>{s.items.length} items, {s.items.filter(i => i.sealed).length} sealed</small></span><Icon n="next" /></a>
        <a className="row" href="#/family"><Icon n="family" /><span className="grow"><b>Family</b><small>{s.members.length} members</small></span><Icon n="next" /></a>
      </div>
      <h2>Coming up</h2>
      {next.length === 0 ? <p className="empty">No reminders yet. Turn one on when you add an item or record a loan.</p> : (
        <div className="tray">
          {next.map(r => <a className="row" key={r.href} href={r.href}><Icon n="clock" /><span className="grow"><b>{r.label}</b><small>{r.sub}</small></span><time>{fmt(r.date)}</time></a>)}
        </div>
      )}
      <a className="textlink" href="#/reminders">See all reminders</a>
    </Screen>
  )
}

export function Vault() {
  const { s, up } = useStore()
  const [tab, setTab] = useState<'family' | 'business'>(s.items.find(i => i.id === s.newId)?.tab ?? 'family')
  const fresh = s.newId
  useEffect(() => () => up({ newId: undefined }), []) // the arrival animation plays once
  const items = s.items.filter(i => i.tab === tab)
  return (
    <Screen title="My vault" tabs>
      <div className="tabs" role="tablist">
        {(['family', 'business'] as const).map(t => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}>
            {t === 'family' ? 'Family' : 'Business'}
            {tab === t && <motion.i layoutId="tab-line" transition={{ type: 'spring', stiffness: 500, damping: 38 }} />}
          </button>
        ))}
      </div>
      {items.length === 0 ? <p className="empty">Nothing in your {tab} vault yet. Tap the plus button to add the first item.</p> : (
        <div className="tray">
          {items.map(i => (
            <motion.a layout className="row" key={i.id} href={'#/item/' + i.id}
              initial={i.id === fresh ? { opacity: 0, y: -28 } : false} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, ease: 'easeOut' }}>
              <Doc sealed={i.sealed} />
              <span className="grow"><b>{i.title}</b><small>{whoText(s, i)}</small></span>
              <Icon n="next" />
            </motion.a>
          ))}
        </div>
      )}
    </Screen>
  )
}

export function ItemDetail({ id, readOnly }: { id: string; readOnly?: boolean }) {
  const { s, up } = useStore()
  const i = s.items.find(x => x.id === id)
  const back = readOnly ? (s.claim.stage === 'released' ? '/f/released' : '/f/home') : '/vault'
  if (!i) return <Screen title="Item" back={back}><p className="empty">This item is not in the vault.</p></Screen>
  return (
    <Screen title={i.title} back={back}
      foot={!readOnly && <button className="btn ghost" onClick={() => { up({ draft: { editId: i.id, who: i.who, members: i.members } }); go('/who') }}>Change who sees it</button>}>
      <div className="preview"><Doc big sealed={i.sealed} /></div>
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
      {readOnly && <p className="hint">Left for you by Mahesh Joshi.</p>}
    </Screen>
  )
}

export function Add() {
  const { up } = useStore()
  const start = (draft: Partial<Item>, to: string) => { up({ draft }); go(to) }
  return (
    <Screen title="Add an item" back="/vault">
      <div className="tray">
        <button className="row" onClick={() => start({ kind: 'photo' }, '/photo')}><Icon n="camera" /><span className="grow"><b>Take a photo</b><small>Of a policy, a deed, a card or a bill</small></span><Icon n="next" /></button>
        <label className="row"><Icon n="upload" /><span className="grow"><b>Upload a file</b><small>A PDF or a picture from this phone</small></span><Icon n="next" />
          <input type="file" className="sr" accept="image/*,application/pdf" onChange={e => { const f = e.target.files?.[0]; if (f) start({ kind: 'file', title: f.name.replace(/\.\w+$/, '') }, '/details') }} />
        </label>
        <button className="row" onClick={() => start({ kind: 'note' }, '/details')}><Icon n="note" /><span className="grow"><b>Write a note</b><small>A locker number, a PIN hint, instructions</small></span><Icon n="next" /></button>
      </div>
    </Screen>
  )
}

export function Photo() {
  const [shot, setShot] = useState(false)
  return (
    <Screen title="Take a photo" back="/add" tone="camera"
      foot={shot
        ? <div className="pair"><button className="btn ghost" onClick={() => setShot(false)}>Retake</button><button className="btn light" onClick={() => go('/details')}>Use this photo</button></div>
        : <button className="shutter" aria-label="Take photo" onClick={() => setShot(true)} />}>
      <div className={'finder' + (shot ? ' shot' : '')}>
        <div className="sample"><b>Life Insurance Corporation</b><i /><i /><i /><i /><i /></div>
      </div>
      <p>{shot ? 'Check that every corner is inside the frame and the text is sharp.' : 'Lay the paper flat and fit it inside the frame.'}</p>
    </Screen>
  )
}

export function Details() {
  const { s, up } = useStore()
  const d = s.draft
  const kind = d.kind ?? 'photo'
  const [tab, setTab] = useState(d.tab ?? 'family')
  const [remind, setRemind] = useState(kind !== 'note')
  const [v, setF] = useState<Record<string, string>>(kind === 'note'
    ? { Title: '', Note: '' }
    : { Type: 'Insurance policy', Name: d.title ?? 'LIC term policy', 'Policy number': '884213907', 'Renewal date': '2027-01-14', 'Amount (₹)': '18400', Nominee: '' })
  const set = (k: string, v: string) => setF(x => ({ ...x, [k]: v }))
  const title = kind === 'note' ? v.Title : v.Name
  const next = () => {
    up({ draft: {
      ...d, kind, tab, title, type: kind === 'note' ? 'Note' : v.Type,
      reminder: remind && v['Renewal date'] ? v['Renewal date'] : undefined,
      fields: Object.entries(v).filter(([k, val]) => !['Type', 'Name', 'Title'].includes(k) && val).map(([k, val]) => [k, k === 'Renewal date' ? fmt(val) : val] as [string, string]),
    } })
    go('/who')
  }
  return (
    <Screen title="Check the details" back="/add" foot={<button className="btn" disabled={!title.trim()} onClick={next}>Continue</button>}>
      {kind !== 'note' && <><div className="preview scan"><Doc big /></div><p>We read these from your {kind === 'photo' ? 'photo' : 'file'}. Correct anything that is wrong.</p></>}
      {Object.keys(v).map((k, i) => (
        <motion.div key={k} initial={kind === 'note' ? false : { opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.9 + i * 0.12 }}>
          <Field label={k} hint={k === 'Nominee' && !v[k] ? 'We could not read this. Type it in if it matters.' : undefined}>
            {k === 'Note'
              ? <textarea rows={5} value={v[k]} onChange={e => set(k, e.target.value)} />
              : <input type={k === 'Renewal date' ? 'date' : 'text'} inputMode={k.startsWith('Amount') ? 'numeric' : undefined} className={k === 'Nominee' && !v[k] ? 'unread' : ''} value={v[k]} onChange={e => set(k, e.target.value)} />}
          </Field>
        </motion.div>
      ))}
      <fieldset><legend>Keep it under</legend>
        <div className="seg">
          {(['family', 'business'] as const).map(t => <label key={t}><input type="radio" name="tab" checked={tab === t} onChange={() => setTab(t)} />{t === 'family' ? 'Family' : 'Business'}</label>)}
        </div>
      </fieldset>
      {kind !== 'note' && (
        <label className="switchline">
          <span><b>Renewal reminder</b><small>{remind && v['Renewal date'] ? `We will remind you on ${fmt(addDays(v['Renewal date'], -14))}, 14 days before.` : 'Off'}</small></span>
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
  const { s, up } = useStore()
  const d = s.draft
  const [who, setWho] = useState<Who>(d.who ?? 'after')
  const [members, setMembers] = useState<string[]>(d.members ?? [])
  const toggle = (id: string) => setMembers(m => (m.includes(id) ? m.filter(x => x !== id) : [...m, id]))
  const ok = who === 'me' || members.length > 0
  const save = () => {
    const access = { who, members: who === 'me' ? [] : members }
    if (d.editId) {
      up(st => ({ items: st.items.map(i => (i.id === d.editId ? { ...i, ...access } : i)), draft: {} }))
      go('/item/' + d.editId)
    } else { up({ draft: { ...d, ...access } }); go('/seal') }
  }
  return (
    <Screen title="Who sees it" back={d.editId ? '/item/' + d.editId : '/details'} foot={<button className="btn" disabled={!ok} onClick={save}>{d.editId ? 'Save' : 'Continue'}</button>}>
      <fieldset className="opts"><legend className="sr">When others can see it</legend>
        {WHO.map(([v, label, sub]) => <label className="opt" key={v}><input type="radio" name="who" checked={who === v} onChange={() => setWho(v)} /><span><b>{label}</b><small>{sub}</small></span></label>)}
      </fieldset>
      <AnimatePresence initial={false}>
        {who !== 'me' && (
          <motion.fieldset className="clip" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.25, ease: 'easeOut' }}>
            <legend>Pick family members</legend>
            <div className="tray">
              {s.members.map(m => <label className="row" key={m.id}><span className="grow"><b>{m.name}</b><small>{m.relation}</small></span><input type="checkbox" checked={members.includes(m.id)} onChange={() => toggle(m.id)} /></label>)}
            </div>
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
  const { s, up } = useStore()
  const d = s.draft
  const [sealed, setSealed] = useState(true)
  const save = () => {
    const id = 'i' + Date.now()
    const item: Item = {
      id, title: d.title || 'Untitled item', type: d.type ?? 'Document', kind: d.kind ?? 'photo', tab: d.tab ?? 'family',
      sealed, who: d.who ?? 'me', members: d.members ?? [], fields: d.fields ?? [], reminder: sealed ? undefined : d.reminder,
    }
    up(st => ({ items: [item, ...st.items], newId: id, draft: {} }))
    go('/saved')
  }
  return (
    <Screen title="Seal it or keep it smart" back="/who" foot={<button className="btn" onClick={save}>{sealed ? 'Seal it' : 'Keep it smart'}</button>}>
      <fieldset className="opts"><legend className="sr">How Vault keeps this item</legend>
        <label className="opt"><input type="radio" name="seal" checked={sealed} onChange={() => setSealed(true)} /><Seal size={36} /><span><b>Seal it</b><small>Locked on this phone before it leaves. No one at Vault can open it. No reminders, and search cannot look inside.</small></span></label>
        <label className="opt"><input type="radio" name="seal" checked={!sealed} onChange={() => setSealed(false)} /><Icon n="eye" size={32} /><span><b>Keep it smart</b><small>The app can read it, so it can remind you before a renewal and find it when you search.</small></span></label>
      </fieldset>
      {sealed && d.reminder && <p className="banner"><Icon n="bell" /><span>Sealing turns off the renewal reminder for {fmt(d.reminder)}, because the app cannot read a sealed item.</span></p>}
    </Screen>
  )
}

export function Saved() {
  const { s } = useStore()
  const i = s.items.find(x => x.id === s.newId) ?? s.items[0]
  return (
    <Screen foot={<a className="btn" href="#/vault">Go to my vault</a>} tone="center">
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
      {all.length === 0 ? <p className="empty">No reminders yet. Turn one on when you add an item or record a loan.</p> : (
        <div className="tray">
          {all.map(r => <a className="row" key={r.href} href={r.href}><Icon n="clock" /><span className="grow"><b>{r.label}</b><small>{r.sub}{r.date < addDays(TODAY, 45) ? ', soon' : ''}</small></span><time>{fmt(r.date)}</time></a>)}
        </div>
      )}
    </Screen>
  )
}
