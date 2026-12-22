import { useId } from 'react'
import { motion } from 'motion/react'
import { fade, SPRING } from './motion'

export type Tone = 'blue' | 'green' | 'red'
const SHAPE = 'M44 4C55 12 67 16 79 17c2 0 3 1 3 3v27c0 24-16 41-36 48q-2 1-4 0C22 88 6 71 6 47V20c0-2 1-3 3-3 12-1 24-5 35-13Z'
const FACE: [Tone, string, string, string][] = [['blue', '#7FB0FF', '#3B7BF6', '#2456D6'], ['green', '#7BEB9C', '#34D065', '#1FA84A'], ['red', '#FF949D', '#F0525F', '#C9202F']]

/** Three faces are stacked and crossfaded, because a gradient itself cannot be animated smoothly. */
export function ShieldIcon({ tone, pop, calm }: { tone: Tone; pop: boolean; calm: boolean }) {
  const id = useId().replace(/\W/g, '')
  const draw = (on: boolean, delay = 0) => ({
    initial: false as const,
    // the wide spacing keeps the next dash, and its round end, off the end of the line
    animate: { pathLength: on || calm ? 1 : 0, pathSpacing: 3, opacity: on ? 1 : 0 },
    transition: calm ? fade : { pathLength: { duration: on ? 0.38 : 0.12, delay, ease: 'easeOut' as const }, opacity: { duration: 0.1, delay: on ? delay : 0 } },
  })
  return (
    <div className="otpv-shield" aria-hidden="true">
      {FACE.map(([t, , c]) => <motion.i key={t} className="otpv-glow" style={{ background: c }} initial={false} animate={{ opacity: tone === t ? 0.55 : 0 }} transition={{ duration: calm ? 0.15 : 0.35 }} />)}
      <div className="otpv-float">
        <motion.svg viewBox="0 0 88 100" fill="none" initial={false} animate={{ scale: pop && !calm ? [1, 1.08, 1] : 1 }} transition={{ duration: 0.42, ease: 'easeOut' }}>
          <defs>
            {FACE.map(([t, a, b, c]) => <linearGradient key={t} id={id + t} x1="0" y1="0" x2="0" y2="1"><stop stopColor={a} /><stop offset=".45" stopColor={b} /><stop offset="1" stopColor={c} /></linearGradient>)}
            <linearGradient id={id + 'rim'} x1="0" y1="0" x2="0" y2="1"><stop stopColor="#fff" stopOpacity=".85" /><stop offset=".5" stopColor="#fff" stopOpacity=".15" /><stop offset="1" stopColor="#fff" stopOpacity=".3" /></linearGradient>
            <linearGradient id={id + 'shine'} x1="1" y1="0" x2=".3" y2="1"><stop stopColor="#fff" stopOpacity=".6" /><stop offset="1" stopColor="#fff" stopOpacity="0" /></linearGradient>
            <clipPath id={id + 'clip'}><path d={SHAPE} /></clipPath>
          </defs>
          {FACE.map(([t], i) => <motion.path key={t} d={SHAPE} fill={`url(#${id + t})`} initial={false} animate={{ opacity: i === 0 || tone === t ? 1 : 0 }} transition={{ duration: calm ? 0.15 : 0.3 }} />)}
          <g clipPath={`url(#${id}clip)`}>
            <path d="M50 0H90V66C88 42 76 20 50 9Z" fill={`url(#${id}shine)`} />
            <path d="M6 62c8 20 22 30 38 35 16-5 30-15 38-35v40H6Z" fill="#000" opacity=".07" />
          </g>
          <path d={SHAPE} transform="translate(2.6 2.9) scale(.94)" stroke={`url(#${id}rim)`} strokeWidth="1.8" />
          <motion.g initial={false} animate={{ scale: tone === 'blue' || calm ? 1 : 0.3, opacity: tone === 'blue' ? 1 : 0 }} transition={calm ? fade : SPRING}>
            <path d="M35 47v-7a9 9 0 0 1 18 0v7" stroke="#fff" strokeWidth="5" strokeLinecap="round" />
            <rect x="29" y="45" width="30" height="23" rx="6" fill="#fff" />
            <path d="M44 54v5" stroke="#3B7BF6" strokeWidth="4" strokeLinecap="round" />
          </motion.g>
          <g stroke="#fff" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round">
            <motion.path d="M29 51l11 11 20-22" {...draw(tone === 'green', 0.04)} />
            <motion.path d="M33 39l22 22" {...draw(tone === 'red', 0.06)} />
            <motion.path d="M55 39L33 61" {...draw(tone === 'red', 0.16)} />
          </g>
        </motion.svg>
      </div>
    </div>
  )
}
