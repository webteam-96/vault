import type { Ref } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { fade, SPRING } from './motion'

export type ButtonLook = 'ready' | 'off' | 'busy' | 'accepted' | 'rejected' | 'continue'

/** One button element from start to finish: only its width, its colour layers and what is inside it change. */
export function VerifyButton({ look, label, continueLabel, calm, ref }: { look: ButtonLook; label: string; continueLabel: string; calm: boolean; ref?: Ref<HTMLButtonElement> }) {
  const round = look === 'busy' || look === 'accepted' || look === 'rejected'
  const layer = look === 'off' ? 'pale' : look === 'accepted' || look === 'continue' ? 'green' : look === 'rejected' ? 'red' : 'wine'
  const text = look === 'continue' ? continueLabel : label
  return (
    <div className="otpv-btnrow">
      {/* aria-disabled, not disabled, while it works: a disabled button would drop keyboard focus */}
      <motion.button ref={ref} className="otpv-btn" data-look={look} disabled={look === 'off'} aria-disabled={round} aria-label={round ? 'Checking your code' : text}
        initial={false} animate={{ width: round ? '56px' : '100%' }} transition={calm ? { duration: 0 } : SPRING} whileTap={round || look === 'off' || calm ? undefined : { scale: 0.98 }}>
        {['pale', 'wine', 'green', 'red'].map(l => <motion.i key={l} className={'otpv-layer ' + l} initial={false} animate={{ opacity: l === layer ? 1 : 0 }} transition={{ duration: calm ? 0.15 : 0.22 }} />)}
        <AnimatePresence initial={false}>
          {!round && <motion.span key={text} className="otpv-label" initial={{ opacity: 0 }} animate={{ opacity: 1, transition: { duration: 0.2, delay: calm ? 0 : 0.26 } }} exit={{ opacity: 0, transition: { duration: 0.1 } }}>{text}</motion.span>}
          {round && (
            <motion.span key="ring" className="otpv-label" initial={{ opacity: 0 }} animate={{ opacity: 1, transition: { duration: 0.18, delay: calm ? 0 : 0.14 } }} exit={{ opacity: 0, transition: { duration: 0.12 } }}>
              <svg className={'otpv-spin' + (look === 'busy' ? '' : ' held')} viewBox="0 0 28 28" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round">
                <circle cx="14" cy="14" r="11" opacity=".28" />
                <motion.circle cx="14" cy="14" r="11" initial={{ pathLength: 0.28 }} animate={{ pathLength: look === 'accepted' ? 1 : 0.28, opacity: look === 'rejected' ? 0 : 1 }} transition={calm ? fade : { duration: 0.32, ease: 'easeOut' }} />
              </svg>
              <svg className="otpv-cross" viewBox="0 0 28 28" fill="none" stroke="#fff" strokeWidth="3.4" strokeLinecap="round">
                {['M9 9l10 10', 'M19 9L9 19'].map((d, i) => <motion.path key={d} d={d} initial={{ pathLength: 0, pathSpacing: 3, opacity: 0 }} animate={look === 'rejected' ? { pathLength: 1, opacity: 1 } : { pathLength: 0, opacity: 0 }} transition={calm ? fade : { duration: 0.2, delay: i * 0.08 }} />)}
              </svg>
            </motion.span>
          )}
        </AnimatePresence>
      </motion.button>
    </div>
  )
}
