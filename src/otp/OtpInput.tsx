import { useEffect, useId, useState, type ClipboardEvent, type CSSProperties, type KeyboardEvent, type RefObject } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { fade, SPRING } from './motion'

export type SlotLook = 'idle' | 'busy' | 'accepted' | 'merged' | 'rejected' | 'clearing' | 'locked'
type How = { drop: boolean; i: number; calm: boolean }

const digit = {
  hidden: ({ calm }: How) => (calm ? { opacity: 0 } : { opacity: 0, y: 10, filter: 'blur(4px)' }),
  // `delay` is set only when a whole code arrives at once (paste or SMS autofill)
  shown: { opacity: 1, y: 0, filter: 'blur(0px)' },
  gone: ({ drop, i, calm }: How) => (calm ? { opacity: 0, transition: fade } : drop
    ? { opacity: 0, y: 16, filter: 'blur(4px)', transition: { duration: 0.22, delay: i * 0.06, ease: 'easeIn' as const } }
    : { opacity: 0, transition: { duration: 0.1 } }),
}

export function OtpInput({ digits, look, bulk, calm, refs, describedBy, onType, onFill }: {
  digits: string[]; look: SlotLook; bulk: boolean; calm: boolean; refs: RefObject<(HTMLInputElement | null)[]>; describedBy: string
  onType: (i: number, d: string) => void; onFill: (from: number, text: string) => void
}) {
  const ring = useId()
  const [active, setActive] = useState(-1)
  const [visit, setVisit] = useState(0) // the ring glides while typing, but starts fresh each time the slots open again
  const n = digits.length
  const open = look === 'idle'
  useEffect(() => { if (!open) setVisit(v => v + 1) }, [open])
  const focus = (i: number) => refs.current[Math.max(0, Math.min(n - 1, i))]?.focus()

  const fill = (i: number, text: string) => {
    const d = text.replace(/\D/g, '').slice(0, n)
    if (!d) return
    const from = d.length === n ? 0 : i // a whole code always starts at the first slot
    onFill(from, d)
    focus(from + d.length)
  }
  const change = (i: number, raw: string) => {
    if (!open) return
    const d = raw.replace(/\D/g, ''), old = digits[i]
    if (!d) { if (!raw) onType(i, ''); return } // a letter changes nothing
    if (d.length > 2 || (d.length === 2 && !old)) return fill(i, d) // SMS autofill puts the whole code into one slot
    onType(i, d.length === 2 ? (d[0] === old ? d[1] : d[0]) : d)
    focus(i + 1)
  }
  const key = (i: number, e: KeyboardEvent) => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); focus(i + (e.key === 'ArrowLeft' ? -1 : 1)) }
    if (e.key === 'Backspace' && open) {
      e.preventDefault()
      if (digits[i]) onType(i, '')
      else if (i > 0) { onType(i - 1, ''); focus(i - 1) }
    }
  }
  const paste = (i: number, e: ClipboardEvent) => { e.preventDefault(); if (open) fill(i, e.clipboardData.getData('text')) }

  const wrong = look === 'rejected', good = look === 'accepted' || look === 'merged'
  return (
    <motion.div className="otpv-row" role="group" aria-label={`${n}-digit code`} style={{ '--n': n } as CSSProperties} initial={false}
      animate={{ x: wrong && !calm ? [0, -10, 9, -7, 5, -2, 0] : 0 }} transition={{ duration: 0.45, ease: 'easeInOut' }}>
      {digits.map((d, i) => (
        <motion.div key={i} className="otpv-slot" data-look={look} data-active={open && active === i || undefined} style={{ '--i': i } as CSSProperties} initial={false}
          animate={look === 'merged' ? { opacity: 0, ...(calm ? {} : { x: `${((n - 1) / 2 - i) * 92}%`, scale: 0.72 }) } : { opacity: 1, x: '0%', scale: 1, y: look === 'accepted' && !calm ? [0, -6, 0] : 0 }}
          transition={calm ? fade : look === 'accepted' ? { duration: 0.34, delay: i * 0.06, ease: 'easeOut' } : { ...SPRING, opacity: { duration: 0.2, delay: 0.06 } }}>
          {open && active === i && <motion.i className="otpv-ring" layoutId={calm ? undefined : ring + visit} transition={SPRING} />}
          <input ref={el => { refs.current[i] = el }} aria-label={`Digit ${i + 1} of ${n}`} aria-describedby={describedBy} aria-invalid={wrong || undefined} type="text" inputMode="numeric" pattern="[0-9]*" autoComplete="one-time-code"
            value={d} readOnly={!open && look !== 'locked'} disabled={look === 'locked' || look === 'merged'} tabIndex={good ? -1 : undefined}
            onChange={e => change(i, e.target.value)} onKeyDown={e => key(i, e)} onPaste={e => paste(i, e)}
            onFocus={e => { setActive(i); e.target.select() }} onBlur={() => setActive(a => (a === i ? -1 : a))} />
          <AnimatePresence custom={{ drop: look === 'clearing', i, calm } satisfies How}>
            {d && <motion.span key={d} className="otpv-digit" aria-hidden="true" custom={{ drop: false, i, calm } satisfies How} variants={digit} initial="hidden" animate="shown" exit="gone"
              transition={calm ? fade : { type: 'spring', stiffness: 520, damping: 26, delay: bulk ? i * 0.04 : 0, filter: { duration: 0.18, delay: bulk ? i * 0.04 : 0 }, opacity: { duration: 0.14, delay: bulk ? i * 0.04 : 0 } }}>{d}</motion.span>}
          </AnimatePresence>
          {open && active === i && !d && <i className="otpv-caret" />}
        </motion.div>
      ))}
    </motion.div>
  )
}
