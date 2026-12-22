import { useCallback, useEffect, useId, useReducer, useRef, type FormEvent, type ReactNode } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { OtpInput, type SlotLook } from './OtpInput'
import { ShieldIcon } from './ShieldIcon'
import { SuccessBurst } from './SuccessBurst'
import { VerifyButton, type ButtonLook } from './VerifyButton'
import { fade, SPRING } from './motion'
import './otp.css'

export type VerifyResult = { ok: true } | { ok: false; attemptsLeft?: number; message?: string }
const COPY = {
  subtitle: 'Enter the 6-digit code sent to your device.',
  verify: 'Verify identity',
  successTitle: 'Identity verified',
  successText: "This device is now trusted. You're all set.",
  footnote: 'Protected by two-step verification',
  next: 'Continue →',
}
export interface OtpVerificationProps {
  length?: number
  resendSeconds?: number
  onVerify: (code: string) => Promise<VerifyResult>
  onResend: () => Promise<void>
  onContinue: () => void
  /** Words for a screen where the code does something else, such as confirming a loan. */
  copy?: Partial<typeof COPY>
  /** Off for an outcome nobody celebrates, such as deleting an account: no rings or particles. */
  celebrate?: boolean
}

export type State = {
  phase: 'idle' | 'verifying' | 'success' | 'error' | 'locked'
  step: number // how far the success or error sequence has played
  digits: string[]
  bulk: boolean // the digits arrived together, so they appear one after another
  retry: boolean // a wrong code was entered since the last new code
  alert: string // red helper line
  attemptsLeft?: number
  reason?: string // the server's own words when a code can no longer be used
  wait: number // seconds until a new code can be asked for
  round: number // goes up with each new code, and restarts the countdown
}
export type Action =
  | { type: 'type'; i: number; d: string } | { type: 'fill'; from: number; text: string }
  | { type: 'submit' } | { type: 'result'; r: VerifyResult } | { type: 'failed' } | { type: 'step'; step: number } | { type: 'reset' }
  | { type: 'tick' } | { type: 'resent'; wait: number } | { type: 'resendFailed'; message: string }

export const start = (length: number, wait: number): State => ({ phase: 'idle', step: 0, digits: Array(length).fill(''), bulk: false, retry: false, alert: '', wait, round: 0 })
const empty = (s: State) => s.digits.map(() => '')
export const FAILED = 'Something went wrong. Try again.'

export function reducer(s: State, a: Action): State {
  switch (a.type) {
    case 'type': return s.phase !== 'idle' ? s : { ...s, bulk: false, alert: '', digits: s.digits.map((d, i) => (i === a.i ? a.d : d)) }
    case 'fill': return s.phase !== 'idle' ? s : { ...s, bulk: true, alert: '', digits: s.digits.map((d, i) => a.text[i - a.from] ?? d) }
    case 'submit': return s.phase !== 'idle' || s.digits.includes('') ? s : { ...s, phase: 'verifying', step: 0, alert: '' }
    case 'result': {
      if (s.phase !== 'verifying') return s
      if (a.r.ok) return { ...s, phase: 'success', step: 0 }
      const n = a.r.attemptsLeft
      const left = n === undefined ? '' : n > 0 ? ` · ${n}\u00a0${n === 1 ? 'attempt' : 'attempts'}\u00a0left` : a.r.message ? '' : ' · No attempts left'
      return { ...s, phase: 'error', step: 0, retry: true, attemptsLeft: n, reason: a.r.message, alert: (a.r.message ?? "That code didn't match") + left }
    }
    case 'failed': return s.phase !== 'verifying' ? s : { ...s, phase: 'idle', alert: FAILED } // not a wrong code: the digits stay
    case 'step': return { ...s, step: a.step, digits: s.phase === 'error' && a.step === 2 ? empty(s) : s.digits }
    case 'reset': return s.phase !== 'error' ? s : s.attemptsLeft === 0 ? { ...s, phase: 'locked', step: 0, alert: '' } : { ...s, phase: 'idle', step: 0, bulk: false }
    case 'tick': return { ...s, wait: Math.max(0, s.wait - 1) }
    case 'resent': return { ...start(s.digits.length, a.wait), round: s.round + 1 }
    case 'resendFailed': return { ...s, alert: a.message }
  }
}

// Milliseconds after the server's answer at which each step begins. The last error entry is the return to idle;
// the last success entry opens the next page.
const TIMES = { success: [300, 600, 1300, 1900, 2900], error: [400, 1300, 1700] }
const CALM = { success: [0, 0, 300, 450, 2000], error: [150, 1300, 1450] }

/** Old and new text share one grid cell, so a change never moves what is below it. */
function Swap({ id, className, calm, delay = 0, children }: { id: string; className: string; calm: boolean; delay?: number; children: ReactNode }) {
  const off = calm ? { opacity: 0 } : { opacity: 0, y: 6, filter: 'blur(4px)' }
  return (
    <div className={'otpv-swap ' + className}>
      <AnimatePresence initial={false}>
        <motion.div key={id} initial={off} animate={{ opacity: 1, y: 0, filter: 'blur(0px)', transition: calm ? fade : { duration: 0.28, delay: 0.06 + delay, ease: 'easeOut' } }}
          exit={{ ...off, ...(calm ? {} : { y: -6 }), transition: { duration: calm ? 0.15 : 0.18 } }}>{children}</motion.div>
      </AnimatePresence>
    </div>
  )
}
const Mark = ({ d, size = 16 }: { d: string; size?: number }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

export function OtpVerification({ length = 6, resendSeconds = 30, onVerify, onResend, onContinue, copy, celebrate = true }: OtpVerificationProps) {
  const t = { ...COPY, ...copy }
  const calm = useReducedMotion() ?? false
  const [s, send] = useReducer(reducer, null, () => start(length, resendSeconds))
  const refs = useRef<(HTMLInputElement | null)[]>([])
  const button = useRef<HTMLButtonElement>(null)
  const run = useRef(0) // answers from an older request are ignored, also after unmount
  const asking = useRef(false), done = useRef(false)
  const helperId = useId()
  const { phase, step } = s

  // Every timer belongs to the phase that started it, so leaving the phase, a new code and unmounting all clear it.
  useEffect(() => {
    if (phase !== 'success' && phase !== 'error') return
    const times = (calm ? CALM : TIMES)[phase]
    const timers = times.map((ms, i) => setTimeout(() => send(phase === 'error' && i === times.length - 1 ? { type: 'reset' } : { type: 'step', step: i + 1 }), ms))
    return () => timers.forEach(clearTimeout)
  }, [phase, calm])
  useEffect(() => {
    const timer = setInterval(() => send({ type: 'tick' }), 1000)
    return () => clearInterval(timer)
  }, [s.round])
  useEffect(() => () => { run.current++ }, [])

  // A fresh, empty set of slots starts at the first one: on opening, after a wrong code, and after a new code.
  useEffect(() => { if (phase === 'idle' && !s.digits.some(Boolean)) refs.current[0]?.focus({ preventScroll: true }) }, [phase, s.round])
  const link = useRef<HTMLButtonElement>(null)
  useEffect(() => { if (phase === 'locked') link.current?.focus({ preventScroll: true }) }, [phase])
  const merged = phase === 'success' && step >= 3
  useEffect(() => { if (merged) button.current?.focus({ preventScroll: true }) }, [merged])

  const leave = () => { if (!done.current) { done.current = true; onContinue() } } // once, by the timer or by the button
  useEffect(() => { if (phase === 'success' && step === 5) leave() }, [phase, step]) // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (merged) return leave()
    if (phase !== 'idle' || s.digits.includes('') || asking.current) return
    asking.current = true // state has not updated yet when Enter and a click arrive together
    const mine = ++run.current
    send({ type: 'submit' })
    try { const r = await onVerify(s.digits.join('')); if (mine === run.current) send({ type: 'result', r }) }
    catch { if (mine === run.current) send({ type: 'failed' }) }
    finally { asking.current = false }
  }
  const resend = async () => {
    if (asking.current) return
    asking.current = true
    const mine = ++run.current
    try { await onResend(); if (mine === run.current) send({ type: 'resent', wait: resendSeconds }) }
    catch (e) { if (mine === run.current) send({ type: 'resendFailed', message: (e as Error)?.message || FAILED }) }
    finally { asking.current = false }
  }
  const onType = useCallback((i: number, d: string) => send({ type: 'type', i, d }), [])
  const onFill = useCallback((from: number, text: string) => send({ type: 'fill', from, text }), [])

  const locked = phase === 'locked'
  const bad = phase === 'error'
  const title = merged ? t.successTitle : locked ? 'Request a new code' : s.retry ? 'Incorrect code' : 'Verification code'
  const subtitle = merged ? t.successText : locked ? (s.reason ?? 'You have used every attempt for this code.') : bad ? 'Double-check the code and try again.' : s.retry ? 'Enter the code again or request a new one.' : t.subtitle
  const slots: SlotLook = merged ? 'merged' : phase === 'success' ? 'accepted' : bad ? (step >= 2 ? 'clearing' : 'rejected') : phase === 'verifying' ? 'busy' : phase
  const look: ButtonLook = merged ? 'continue' : phase === 'success' ? 'accepted' : bad ? 'rejected' : phase === 'verifying' ? 'busy' : locked || s.digits.includes('') ? 'off' : 'ready'
  const alert = bad ? (step >= 1 ? s.alert : '') : s.alert
  const again = s.wait > 0 && !locked
    ? <span>Didn't get a code? Resend in <b className="otpv-clock">{clock(s.wait)}</b></span>
    : <span>Didn't get a code? <button ref={link} type="button" className="otpv-link" onClick={resend}>Resend code</button></span>
  const helper = phase === 'success' ? (step >= 4 ? 'safe' : 'none') : phase === 'verifying' ? 'busy' : alert ? 'alert' : bad ? 'none' : 'again'

  return (
    <div className="otpv">
      <form className="otpv-card" onSubmit={submit} noValidate>
        <div className="otpv-top">
          {celebrate && !calm && phase === 'success' && step >= 2 && <SuccessBurst />}
          <ShieldIcon tone={bad ? 'red' : phase === 'success' && step >= 1 ? 'green' : 'wine'} pop={phase === 'success' && step >= 2} calm={calm} />
        </div>
        <Swap id={title} className="otpv-title" calm={calm}><h2>{title}</h2></Swap>
        <Swap id={subtitle} className="otpv-sub" calm={calm} delay={calm ? 0 : 0.04}><p>{subtitle}</p></Swap>

        <div className="otpv-code">
          <motion.i className="otpv-flash" initial={false} animate={{ opacity: bad && step === 0 ? 1 : 0 }} transition={{ duration: bad && step === 0 ? 0.08 : 0.3 }} />
          <OtpInput digits={s.digits} look={slots} bulk={s.bulk} calm={calm} refs={refs} describedBy={helperId} onType={onType} onFill={onFill} />
          {merged && (
            <motion.div className="otpv-pill" initial={calm ? { opacity: 0 } : { opacity: 0, clipPath: 'inset(0% 42% 0% 42% round 30px)' }} animate={calm ? { opacity: 1 } : { opacity: 1, clipPath: 'inset(0% 0% 0% 0% round 30px)' }}
              transition={calm ? fade : { opacity: { duration: 0.16, delay: 0.08 }, clipPath: { duration: 0.42, delay: 0.1, ease: [0.22, 1, 0.36, 1] } }}>
              <i><Mark d="M5 12.5l4.5 4.5L19 7.5" /></i><b>Code accepted</b><span>{s.digits.join('')}</span>
            </motion.div>
          )}
        </div>

        <div id={helperId}>
          <Swap id={helper === 'alert' ? alert : helper} className="otpv-help" calm={calm}>
            {helper === 'busy' ? <span>Checking your code securely…</span>
              : helper === 'safe' ? <span className="safe"><Mark d="M12 3l7 2.6v5.6c0 4.4-3 8-7 9.8-4-1.8-7-5.4-7-9.8V5.6Z M9 11.8l2.2 2.2 3.9-4.2" />{t.footnote}</span>
              : helper === 'alert' ? <span className="bad"><Mark d="M12 8v5 M12 16.5v.01 M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18" />{alert}</span>
              : helper === 'again' ? again : null}
          </Swap>
        </div>
        <VerifyButton ref={button} look={look} label={t.verify} continueLabel={t.next} calm={calm} />
        {/* While the red line holds the helper's place, the way to a new code stays reachable here. */}
        <div className="otpv-foot">{helper === 'alert' && !bad && again}</div>

        <p className="otpv-sr" aria-live="polite">{phase === 'verifying' ? 'Checking your code securely…' : merged ? `${t.successTitle}. ${t.successText}` : locked ? `${title}. ${subtitle}` : ''}</p>
        <p className="otpv-sr" role="alert">{alert}</p>
      </form>
    </div>
  )
}
