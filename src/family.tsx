import { useState } from 'react'
import { motion } from 'motion/react'
import { addDays, FAMILY_ME, fmt, go, names, OWNER, TODAY, useStore, type Stage } from './store'
import { inviteMember } from './api'
import { Doc, Field, Hold, Icon, Screen, Seal } from './ui'

// Owner side

export function Family() {
  const { s, signedIn } = useStore()
  const count = (id: string, who: string) => s.items.filter(i => i.who === who && i.members.includes(id)).length
  return (
    <Screen title="Family members" tabs foot={<a className="btn" href="#/invite">Invite a family member</a>}>
      {s.members.length === 0 && <p className="empty">No one yet. Add the people who should see your papers, now or after your death.</p>}
      <div className="tray">
        {s.members.map(m => (
          <div className="row" key={m.id}>
            <span className="grow"><b>{m.name}</b><small>{m.relation}{m.joined ? '' : ', invited, not joined yet'}</small></span>
            <span className="end"><small>Sees {count(m.id, 'now')} now</small><small>{count(m.id, 'after')} after your death</small></span>
          </div>
        ))}
      </div>
      <h2>Release settings</h2>
      <a className="tray row" href="#/release">
        <Icon n="clock" />
        <span className="grow"><b>{s.release.days}-day waiting period</b><small>{signedIn ? 'Not saved to your account yet. ' : ''}{s.release.trusted.length ? `Trusted: ${names(s, s.release.trusted)}. 2 must agree.` : 'No trusted people picked yet'}</small></span>
        <Icon n="next" />
      </a>
    </Screen>
  )
}

export function Invite() {
  const { refresh } = useStore()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  return (
    <Screen title="Invite a family member" back="/family" foot={<><p role="alert" className="err">{err}</p><button className="btn" form="invite" disabled={busy}>{busy ? 'Adding…' : 'Add to my family'}</button></>}>
      <form id="invite" className="stack" onSubmit={async e => {
        e.preventDefault()
        const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>
        setBusy(true); setErr('')
        try {
          await inviteMember({ name: f.name, relation: f.relation, phone: f.phone })
          await refresh()
          go('/family')
        } catch (x) { setErr((x as Error).message); setBusy(false) }
      }}>
        <Field label="Name"><input name="name" required maxLength={80} autoComplete="off" /></Field>
        <Field label="Relationship">
          <select name="relation" required defaultValue="">
            <option value="" disabled>Choose one</option>
            {['Wife', 'Husband', 'Son', 'Daughter', 'Mother', 'Father', 'Brother', 'Sister', 'Other'].map(r => <option key={r}>{r}</option>)}
          </select>
        </Field>
        <Field label="Mobile number" hint="Vault does not send invite messages yet. Ask them to sign up with this number; they see nothing until you share an item with them.">
          <input name="phone" type="tel" inputMode="numeric" required pattern="[6-9][0-9]{9}" maxLength={10} title="A 10-digit Indian mobile number" />
        </Field>
      </form>
    </Screen>
  )
}

export function Release() {
  const { s, up } = useStore()
  const [days, setDays] = useState(s.release.days)
  const [trusted, setTrusted] = useState(s.release.trusted)
  const full = trusted.length >= 3
  return (
    <Screen title="Release settings" back="/family"
      foot={<button className="btn" disabled={trusted.length < 2} onClick={() => { up({ release: { days, trusted } }); go('/family') }}>Save</button>}>
      <fieldset><legend>Waiting period</legend>
        <p>After Vault approves a claim, your family waits this long before anything is released. You can cancel at any time during it.</p>
        <div className="seg">
          {[7, 14, 30].map(d => <label key={d}><input type="radio" name="days" checked={days === d} onChange={() => setDays(d)} />{d} days</label>)}
        </div>
      </fieldset>
      <fieldset><legend>Trusted people</legend>
        <p>Pick up to 3. Two of them must agree that you have died before Vault releases anything.</p>
        <div className="tray">
          {s.members.map(m => {
            const on = trusted.includes(m.id)
            return (
              <label className="row" key={m.id}>
                <span className="grow"><b>{m.name}</b><small>{m.relation}</small></span>
                <input type="checkbox" checked={on} disabled={!on && full} onChange={() => setTrusted(t => (on ? t.filter(x => x !== m.id) : [...t, m.id]))} />
              </label>
            )
          })}
        </div>
        <p className="hint" aria-live="polite">{trusted.length < 2 ? 'Pick at least 2 people.' : full ? 'You have picked 3, the most allowed.' : `${trusted.length} picked.`}</p>
      </fieldset>
    </Screen>
  )
}

export function Alert() {
  const { s, up } = useStore()
  const c = s.claim
  if (c.stage !== 'none' && c.stage !== 'raised') {
    return <Screen title="Death reported" back="/home"><p className="empty">There is no open claim to cancel.</p></Screen>
  }
  return (
    <Screen title="Death reported" back="/home" tone="grave"
      foot={<><Hold onDone={() => { up({ claim: { ...c, stage: 'cancelled' } }); go('/cancelled') }}>I'm alive, cancel this</Hold><p className="hint">Press and hold until the bar fills.</p></>}>
      <Icon n="alert" size={40} />
      <p className="lead"><b>Sunita Joshi</b>, your wife, told Vault on {fmt(TODAY)} that you have died.</p>
      <p>Nothing has been shared. If you do nothing, Vault will check the death certificate and, after your {s.release.days}-day waiting period, release the items you left for your family.</p>
      <p>If you are reading this, cancel the claim now.</p>
    </Screen>
  )
}

export const Cancelled = () => (
  <Screen tone="center" foot={<a className="btn" href="#/home">Back to home</a>}>
    <Icon n="check" size={48} />
    <h1>Claim cancelled</h1>
    <p>Nothing was shared. Your vault is exactly as you left it.</p>
    <p>Sunita Joshi has been told that you cancelled the claim.</p>
  </Screen>
)

// Family member side (seen as Sunita)

const Paused = () => (
  <motion.p className="banner bad" initial={{ y: -16, opacity: 0 }} animate={{ y: 0, opacity: 1 }}>
    <Icon n="alert" /><span><b>Release is paused.</b> Vault has been told about a family dispute or a court order. Contact Vault support.</span>
  </motion.p>
)

export function FHome() {
  const { s } = useStore()
  const shared = s.items.filter(i => i.who === 'now' && i.members.includes(FAMILY_ME))
  const open = ['raised', 'review', 'waiting'].includes(s.claim.stage)
  return (
    <Screen title="Family home">
      {s.claim.paused && <Paused />}
      {open && <a className="banner" href={s.claim.stage === 'waiting' ? '#/f/waiting' : '#/f/claim'}><Icon n="clock" /><span><b>Your claim is in progress.</b> See where it is.</span></a>}
      {s.claim.stage === 'released' && <a className="banner" href="#/f/released"><Icon n="eye" /><span><b>Items have been released to you.</b> Open them.</span></a>}
      <h2>Shared with you by {OWNER}</h2>
      {shared.length === 0 ? <p className="empty">Nothing is shared with you yet.</p> : (
        <div className="tray">{shared.map(i => <a className="row" key={i.id} href={'#/f/item/' + i.id}><Doc sealed={i.sealed} /><span className="grow"><b>{i.title}</b><small>{i.type}</small></span><Icon n="next" /></a>)}</div>
      )}
      <h2>Your private space</h2>
      <a className="tray row" href="#/welcome"><Icon n="lock" /><span className="grow"><b>Start your own vault</b><small>Only you see what you keep here.</small></span><Icon n="next" /></a>
      {!open && s.claim.stage !== 'released' && <a className="textlink quiet" href="#/f/report">Report a death</a>}
    </Screen>
  )
}

export function FReport() {
  const { s } = useStore()
  const named = s.members.some(m => m.id === FAMILY_ME)
  return (
    <Screen title="Report a death" back="/f/home" tone="grave" foot={named && <button className="btn" form="report">Continue</button>}>
      {!named ? <p className="banner bad"><Icon n="alert" /><span>You are not named by the owner, so you cannot raise a claim here. Contact Vault support.</span></p> : (
        <form id="report" className="stack" onSubmit={e => { e.preventDefault(); go('/f/certificate') }}>
          <p>We are sorry for your loss. We will ask for three things, then check them with care.</p>
          <Field label="Who has died"><select required><option>{OWNER}</option></select></Field>
          <Field label="Date of death"><input type="date" required max={TODAY} /></Field>
          <Field label="Your relationship to them"><select required defaultValue="Wife">{['Wife', 'Husband', 'Son', 'Daughter', 'Other'].map(r => <option key={r}>{r}</option>)}</select></Field>
        </form>
      )}
    </Screen>
  )
}

export function FCert() {
  const { s, up } = useStore()
  const [file, setFile] = useState('')
  const submit = () => { up({ claim: { ...s.claim, stage: 'raised', approvals: [], cert: 'pending', releaseOn: undefined } }); go('/f/claim') }
  return (
    <Screen title="Upload the death certificate" back="/f/report" tone="grave" foot={<button className="btn" disabled={!file} onClick={submit}>Submit claim</button>}>
      <p>A photo or a PDF of the certificate issued by the municipal office. Vault reviewers see the certificate. They never see what is inside the vault.</p>
      <label className="drop">
        <Icon n={file ? 'check' : 'upload'} size={28} />
        <b>{file || 'Photograph or upload the certificate'}</b>
        <input type="file" className="sr" accept="image/*,application/pdf" capture="environment" onChange={e => setFile(e.target.files?.[0]?.name ?? '')} />
      </label>
      {!file && <button type="button" className="textlink" onClick={() => setFile('death-certificate.jpg')}>Prototype: attach a sample certificate</button>}
    </Screen>
  )
}

const STEPS: [string, string][] = [
  ['Claim received', 'We have your certificate.'],
  [`${OWNER.split(' ')[0]} is alerted`, 'If this is a mistake, he can cancel it.'],
  ['Vault checks the certificate', 'Two reviewers approve, and two trusted people agree.'],
  ['Waiting period', 'Set by the owner.'],
  ['Items released', 'You see only what was left for you.'],
]
const AT: Record<Stage, number> = { none: -1, cancelled: -1, raised: 1, review: 2, waiting: 3, released: 5 }

export function FClaim() {
  const { s } = useStore()
  const c = s.claim
  const at = AT[c.stage]
  return (
    <Screen title="Claim received" back="/f/home" tone="grave" foot={c.stage === 'waiting' ? <a className="btn" href="#/f/waiting">See the release date</a> : c.stage === 'released' ? <a className="btn" href="#/f/released">Open released items</a> : undefined}>
      {c.paused && <Paused />}
      {c.stage === 'none' && <p className="empty">You have not reported anything.</p>}
      {c.stage === 'cancelled' && <p className="banner"><Icon n="check" /><span><b>The claim was cancelled.</b> {OWNER} told Vault he is alive. Nothing was shared.</span></p>}
      {c.cert === 'more' && at === 2 && <p className="banner bad"><Icon n="alert" /><span><b>We need one more document.</b> We could not verify the certificate online. Please send a hospital or crematorium record to Vault support.</span></p>}
      {at > 0 && (
        <>
          <p>We send you a message at each step.</p>
          <ol className="steps">
            {STEPS.map(([t, sub], i) => <li key={t} className={i < at ? 'done' : i === at ? 'now' : ''} aria-current={i === at ? 'step' : undefined}><b>{t}</b><small>{i === 3 ? `${s.release.days} days` : sub}</small></li>)}
          </ol>
        </>
      )}
    </Screen>
  )
}

export function FWaiting() {
  const { s } = useStore()
  const c = s.claim
  if (c.stage !== 'waiting') {
    return <Screen title="Waiting period" back="/f/claim"><p className="empty">{c.stage === 'released' ? 'The waiting period is over.' : 'The waiting period starts after Vault approves the claim.'}</p>{c.stage === 'released' && <a className="btn" href="#/f/released">Open released items</a>}</Screen>
  }
  const on = c.releaseOn ?? addDays(TODAY, s.release.days)
  return (
    <Screen title="Waiting period" back="/f/claim" tone="center grave">
      {c.paused && <Paused />}
      <svg className="ring" viewBox="0 0 120 120" role="img" aria-label={`${s.release.days} days left`}>
        <circle cx="60" cy="60" r="52" />
        <circle cx="60" cy="60" r="52" pathLength="100" strokeDasharray="100" strokeDashoffset="0" />
        <text x="60" y="62" textAnchor="middle">{s.release.days}</text>
        <text x="60" y="80" textAnchor="middle" className="unit">days left</text>
      </svg>
      <p className="lead">Items will be released on <b>{fmt(on)}</b>.</p>
      <p>Vault approved the claim on {fmt(TODAY)}. The owner chose a {s.release.days}-day wait before anything is shared.</p>
    </Screen>
  )
}

export function FReleased() {
  const { s } = useStore()
  const mine = s.items.filter(i => i.who === 'after' && i.members.includes(FAMILY_ME))
  if (s.claim.stage !== 'released') return <Screen title="Items released" back="/f/home"><p className="empty">Nothing has been released yet.</p></Screen>
  return (
    <Screen title="Items released" back="/f/home" tone="grave">
      <p>{OWNER} left these {mine.length} items for you. No one else can see them.</p>
      <div className="tray">
        {mine.map((i, n) => (
          <motion.a className="row" key={i.id} href={'#/f/item/' + i.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: n * 0.06 }}>
            <span className="lift"><Doc />{i.sealed && <motion.span initial={{ y: 0, opacity: 1 }} animate={{ y: -12, opacity: 0 }} transition={{ delay: 0.5 + n * 0.06, duration: 0.5 }}><Seal size={22} /></motion.span>}</span>
            <span className="grow"><b>{i.title}</b><small>{i.type}</small></span><Icon n="next" />
          </motion.a>
        ))}
      </div>
    </Screen>
  )
}
